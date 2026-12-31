/**
 * Field-level conflict resolution & additive stock-delta helpers
 * for Modern Technology Center (MTC Salalah) Local LAN Server.
 */

const SYSTEM_FIELDS = new Set([
  'id',
  '_version',
  '_updatedAt',
  '_updatedBy',
  '_fieldTimestamps',
  '_deleted',
]);

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Performs field-level merge between an existing stored record and an incoming update.
 * - Different fields modified by two users at the same time -> BOTH changes are preserved!
 * - Same field modified by two users from the same/stale baseVersion -> newer timestamp wins
 *   AND a conflict entry is returned so the Owner can review/restore without silent data loss.
 */
export function mergeDocumentFields({
  collection,
  docId,
  existingRecord,
  incomingData,
  incomingActor = 'staff',
  incomingTimestamp = Date.now(),
  baseVersion = null,
}) {
  if (!existingRecord) {
    const fieldTimestamps = {};
    const cleanData = {};
    for (const [k, v] of Object.entries(incomingData || {})) {
      if (SYSTEM_FIELDS.has(k) || v === undefined) continue;
      cleanData[k] = v;
      fieldTimestamps[k] = incomingTimestamp;
    }
    return {
      mergedData: cleanData,
      fieldTimestamps,
      nextVersion: 1,
      changedFields: Object.keys(cleanData),
      conflicts: [],
    };
  }

  const prevData = existingRecord.data || {};
  const prevFieldTs = existingRecord.fieldTimestamps || {};
  const prevVersion = Number(existingRecord.version) || 1;
  const isStaleBase = typeof baseVersion === 'number' && baseVersion < prevVersion;

  const mergedData = { ...prevData };
  const fieldTimestamps = { ...prevFieldTs };
  const changedFields = [];
  const conflicts = [];

  for (const [field, incomingVal] of Object.entries(incomingData || {})) {
    if (SYSTEM_FIELDS.has(field) || incomingVal === undefined) continue;
    const prevVal = prevData[field];
    if (deepEqual(prevVal, incomingVal)) continue;

    const prevTs = Number(prevFieldTs[field]) || Number(existingRecord.updatedAt) || 0;

    // Concurrent same-field edit detected when baseVersion is stale AND another actor modified this field
    if (
      isStaleBase &&
      prevVal !== undefined &&
      existingRecord.updatedBy &&
      existingRecord.updatedBy !== incomingActor
    ) {
      conflicts.push({
        collection,
        docId,
        field,
        localValue: prevVal,
        remoteValue: incomingVal,
        localActor: existingRecord.updatedBy,
        remoteActor: incomingActor,
        localTimestamp: prevTs,
        remoteTimestamp: incomingTimestamp,
        winner: incomingTimestamp >= prevTs ? 'incoming' : 'existing',
      });
    }

    if (incomingTimestamp >= prevTs || !isStaleBase) {
      mergedData[field] = incomingVal;
      fieldTimestamps[field] = incomingTimestamp;
      changedFields.push(field);
    }
  }

  return {
    mergedData,
    fieldTimestamps,
    nextVersion: changedFields.length > 0 ? prevVersion + 1 : prevVersion,
    changedFields,
    conflicts,
  };
}
