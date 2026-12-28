# Security Specification — مركز التقنية الحديثة - صلالة

## 1. Data Invariants
- `/products/{productId}` is publicly readable; only verified admins (`ahmedmansour559@gmail.com`, `ghadmush@gmail.com`, or doc in `/admins/{uid}`) may create, update, or delete products.
- `/orders/{orderId}` and `/maintenance/{ticketId}` contain PII (`customerName`, `customerPhone`, `address`). Reads (`get`/`list`) are strictly restricted to `resource.data.ownerId == request.auth.uid || isAdmin()`.
- Order creation requires `status == 'new'`, `ownerId == request.auth.uid`, verified email, bounded `items` (1..20), and `createdAt == updatedAt == request.time`.
- Maintenance ticket creation requires `status == 'received'`, `quoteAmount == 0`, `quoteNote == ''`, `ownerId == request.auth.uid`, verified email, and `createdAt == updatedAt == request.time`.
- Customers cannot modify `ownerId`, `createdAt`, `quoteAmount`, `quoteNote`, or advance repair stages arbitrarily. Customers may only:
  - Approve a quoted maintenance ticket (`quoted -> in_progress`), or
  - Cancel their own `received`/`quoted` ticket or `new` order.
- Terminal states (`completed`, `delivered`, `cancelled`) block non-admin mutations.
- Subcollection messages (`/orders/{orderId}/messages`, `/maintenance/{ticketId}/messages`) enforce the Master Gate: parent document must exist and caller must be parent `ownerId` or `isAdmin()`. `senderRole == 'admin'` is rejected unless `isAdmin()`.

## 2. Dirty Dozen Attack Payloads
1. Unauthenticated write to `/products/p1` with `price: 1`.
2. Authenticated non-admin creates/updates `/products/p1`.
3. Spoofed admin email (`email: 'ahmedmansour559@gmail.com'`, `email_verified: false`) tries writing `/products/p1`.
4. Customer creates `/maintenance/t1` with `ownerId: 'other-user-uid'`.
5. Customer creates `/maintenance/t1` with `quoteAmount: 5` and `status: 'ready'`.
6. Customer updates `/maintenance/t1` with shadow field `isPaid: true`.
7. Customer updates `/maintenance/t1` changing `quoteAmount` from `25` to `0`.
8. Customer updates `/maintenance/t1` after `status == 'delivered'`.
9. Customer creates `/orders/o1` with client-forged `createdAt` or `items.size() == 25`.
10. Customer reads another user's `/orders/o2` or runs unfiltered `list` on `/orders`.
11. Customer posts message in `/maintenance/t1/messages/m1` with `senderRole: 'admin'`.
12. Oversized document ID (`> 128` chars) or invalid characters (`$bad/id`).
