import React from 'react';
import { SHOP_INFO } from '../data/catalog';
import type { InvoiceTemplateId } from '../types';

export type InvoiceLayoutMode =
  | 'mtc_signature'
  | 'ribbon_editorial'
  | 'executive_banner'
  | 'split_asymmetric'
  | 'swiss_minimal'
  | 'bilingual_official';

export interface InvoiceDesignSpec {
  layout: InvoiceLayoutMode;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  surfaceTint: string;
  crestBg: string;
  crestStroke: string;
  crestText: string;
  headerBg: string;
  headerText: string;
  headerSubText: string;
  headerRule: string;
  topBarClass: string;
  docTitleText: string;
  docCodeBg: string;
  docCodeText: string;
  metaBg: string;
  metaBorder: string;
  metaLabel: string;
  tableHeadBg: string;
  tableHeadText: string;
  tableHeadBorder: string;
  tableStripeBg: string;
  tableBorder: string;
  totalBoxBg: string;
  totalBoxBorder: string;
  totalLabelText: string;
  totalValueText: string;
  totalGrandBg: string;
  totalGrandText: string;
  totalGrandAmount: string;
  warrantyBg: string;
  warrantyBorder: string;
  warrantyTitle: string;
  isFramedPage?: boolean;
  frameColor?: string;
}

export const INVOICE_DESIGN_SPECS: Record<InvoiceTemplateId, InvoiceDesignSpec> = {
  // User's Official Custom Signature Invoice Design (clean white letterhead, MTC circuit logo, Arabic & English, VAT/Bank AC, Arabic amount-in-words)
  classic_blue: {
    layout: 'mtc_signature',
    primaryHex: '#0E4B8A',
    secondaryHex: '#991B1B',
    accentHex: '#0E4B8A',
    surfaceTint: 'bg-[#F6F9FC]',
    crestBg: '#FFFFFF',
    crestStroke: '#1E293B',
    crestText: '#0E4B8A',
    headerBg: 'bg-white',
    headerText: 'text-[#0E4B8A]',
    headerSubText: 'text-slate-600',
    headerRule: 'border-[#0E4B8A]',
    topBarClass: 'bg-gradient-to-l from-[#0E4B8A] via-[#0E4B8A] to-[#991B1B]',
    docTitleText: 'text-[#0E3F73]',
    docCodeBg: 'bg-[#0E4B8A]',
    docCodeText: 'text-white',
    metaBg: 'bg-[#F8FAFC]',
    metaBorder: 'border-slate-300',
    metaLabel: 'text-slate-600',
    tableHeadBg: 'bg-white',
    tableHeadText: 'text-slate-900',
    tableHeadBorder: 'border-[#0E4B8A]',
    tableStripeBg: 'bg-slate-50/40',
    tableBorder: 'border-slate-200',
    totalBoxBg: 'bg-white',
    totalBoxBorder: 'border-slate-300',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-[#0E4B8A]',
    totalGrandText: 'text-sky-100',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-slate-50/70',
    warrantyBorder: 'border-slate-200',
    warrantyTitle: 'text-[#0E4B8A]',
  },

  minimal_clean: {
    layout: 'swiss_minimal',
    primaryHex: '#111827',
    secondaryHex: '#4B5563',
    accentHex: '#111827',
    surfaceTint: 'bg-white',
    crestBg: '#FFFFFF',
    crestStroke: '#111827',
    crestText: '#111827',
    headerBg: 'bg-white',
    headerText: 'text-neutral-950',
    headerSubText: 'text-neutral-500',
    headerRule: 'border-neutral-900',
    topBarClass: 'bg-neutral-950',
    docTitleText: 'text-neutral-950',
    docCodeBg: 'bg-neutral-950',
    docCodeText: 'text-white',
    metaBg: 'bg-white',
    metaBorder: 'border-neutral-300',
    metaLabel: 'text-neutral-500',
    tableHeadBg: 'bg-neutral-100',
    tableHeadText: 'text-neutral-950',
    tableHeadBorder: 'border-neutral-900',
    tableStripeBg: 'bg-neutral-50/50',
    tableBorder: 'border-neutral-200',
    totalBoxBg: 'bg-white',
    totalBoxBorder: 'border-neutral-300',
    totalLabelText: 'text-neutral-600',
    totalValueText: 'text-neutral-950',
    totalGrandBg: 'bg-neutral-950',
    totalGrandText: 'text-neutral-200',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-neutral-50/70',
    warrantyBorder: 'border-neutral-200',
    warrantyTitle: 'text-neutral-900',
  },

  crimson_red: {
    layout: 'split_asymmetric',
    primaryHex: '#991B1B',
    secondaryHex: '#DC2626',
    accentHex: '#B91C1C',
    surfaceTint: 'bg-[#FEF7F7]',
    crestBg: '#991B1B',
    crestStroke: '#FCA5A5',
    crestText: '#FFFFFF',
    headerBg: 'bg-white',
    headerText: 'text-[#7F1D1D]',
    headerSubText: 'text-slate-600',
    headerRule: 'border-[#991B1B]/25',
    topBarClass: 'bg-gradient-to-l from-[#7F1D1D] via-[#B91C1C] to-[#DC2626]',
    docTitleText: 'text-[#991B1B]',
    docCodeBg: 'bg-[#991B1B]',
    docCodeText: 'text-white',
    metaBg: 'bg-[#FEF8F8]',
    metaBorder: 'border-[#F3C6C6]',
    metaLabel: 'text-[#991B1B]',
    tableHeadBg: 'bg-[#8F1818]',
    tableHeadText: 'text-white',
    tableHeadBorder: 'border-[#7F1D1D]',
    tableStripeBg: 'bg-[#FFF9F9]',
    tableBorder: 'border-rose-100',
    totalBoxBg: 'bg-[#FFF9F9]',
    totalBoxBorder: 'border-[#F3C6C6]',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-[#8F1818]',
    totalGrandText: 'text-red-100',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-stone-50',
    warrantyBorder: 'border-stone-200',
    warrantyTitle: 'text-[#991B1B]',
  },

  executive_black: {
    layout: 'executive_banner',
    primaryHex: '#0C0F14',
    secondaryHex: '#C59B43',
    accentHex: '#C59B43',
    surfaceTint: 'bg-[#FAF9F6]',
    crestBg: '#171C26',
    crestStroke: '#D4AF5A',
    crestText: '#F4DF9F',
    headerBg: 'bg-[#0D1117]',
    headerText: 'text-white',
    headerSubText: 'text-neutral-300',
    headerRule: 'border-[#C59B43]/50',
    topBarClass: 'bg-[#C59B43]',
    docTitleText: 'text-[#0D1117]',
    docCodeBg: 'bg-[#0D1117]',
    docCodeText: 'text-[#E8C872]',
    metaBg: 'bg-[#FAF9F5]',
    metaBorder: 'border-[#E3D9C1]',
    metaLabel: 'text-[#7C5E1A]',
    tableHeadBg: 'bg-[#12161F]',
    tableHeadText: 'text-[#F6E4B0]',
    tableHeadBorder: 'border-[#C59B43]',
    tableStripeBg: 'bg-[#FBFAF7]',
    tableBorder: 'border-stone-200',
    totalBoxBg: 'bg-[#FAF9F5]',
    totalBoxBorder: 'border-[#DDD2B8]',
    totalLabelText: 'text-stone-600',
    totalValueText: 'text-stone-950',
    totalGrandBg: 'bg-[#0D1117]',
    totalGrandText: 'text-neutral-300',
    totalGrandAmount: 'text-[#E8C872]',
    warrantyBg: 'bg-[#FAF9F5]',
    warrantyBorder: 'border-[#E3D9C1]',
    warrantyTitle: 'text-[#0D1117]',
  },

  blue_red_duo: {
    layout: 'ribbon_editorial',
    primaryHex: '#103B82',
    secondaryHex: '#C81E1E',
    accentHex: '#C81E1E',
    surfaceTint: 'bg-[#F5F7FC]',
    crestBg: '#103B82',
    crestStroke: '#EF4444',
    crestText: '#FFFFFF',
    headerBg: 'bg-white',
    headerText: 'text-[#103B82]',
    headerSubText: 'text-slate-600',
    headerRule: 'border-[#103B82]/20',
    topBarClass: 'bg-gradient-to-l from-[#103B82] via-[#103B82] to-[#C81E1E]',
    docTitleText: 'text-[#103B82]',
    docCodeBg: 'bg-[#C81E1E]',
    docCodeText: 'text-white',
    metaBg: 'bg-[#F6F8FC]',
    metaBorder: 'border-[#CBD7EE]',
    metaLabel: 'text-[#103B82]',
    tableHeadBg: 'bg-[#103B82]',
    tableHeadText: 'text-white',
    tableHeadBorder: 'border-[#C81E1E]',
    tableStripeBg: 'bg-[#F8FAFE]',
    tableBorder: 'border-slate-200',
    totalBoxBg: 'bg-white',
    totalBoxBorder: 'border-[#CBD7EE]',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-gradient-to-l from-[#103B82] to-[#B91C1C]',
    totalGrandText: 'text-white/90',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-slate-50',
    warrantyBorder: 'border-slate-200',
    warrantyTitle: 'text-[#C81E1E]',
  },

  obsidian_red: {
    layout: 'executive_banner',
    primaryHex: '#121419',
    secondaryHex: '#DC2626',
    accentHex: '#DC2626',
    surfaceTint: 'bg-slate-50',
    crestBg: '#1E2129',
    crestStroke: '#EF4444',
    crestText: '#FFFFFF',
    headerBg: 'bg-[#121419]',
    headerText: 'text-white',
    headerSubText: 'text-slate-300',
    headerRule: 'border-red-600/60',
    topBarClass: 'bg-[#DC2626]',
    docTitleText: 'text-[#121419]',
    docCodeBg: 'bg-[#DC2626]',
    docCodeText: 'text-white',
    metaBg: 'bg-slate-50',
    metaBorder: 'border-slate-300',
    metaLabel: 'text-[#B91C1C]',
    tableHeadBg: 'bg-[#181B22]',
    tableHeadText: 'text-white',
    tableHeadBorder: 'border-[#DC2626]',
    tableStripeBg: 'bg-slate-50/70',
    tableBorder: 'border-slate-200',
    totalBoxBg: 'bg-slate-50',
    totalBoxBorder: 'border-slate-300',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-950',
    totalGrandBg: 'bg-[#121419]',
    totalGrandText: 'text-slate-300',
    totalGrandAmount: 'text-[#F87171]',
    warrantyBg: 'bg-slate-50',
    warrantyBorder: 'border-slate-200',
    warrantyTitle: 'text-[#B91C1C]',
  },

  royal_navy: {
    layout: 'executive_banner',
    primaryHex: '#0F1D44',
    secondaryHex: '#38BDF8',
    accentHex: '#0284C7',
    surfaceTint: 'bg-[#F3F6FC]',
    crestBg: '#192C63',
    crestStroke: '#7DD3FC',
    crestText: '#FFFFFF',
    headerBg: 'bg-[#0F1D44]',
    headerText: 'text-white',
    headerSubText: 'text-sky-100/85',
    headerRule: 'border-sky-400/40',
    topBarClass: 'bg-[#38BDF8]',
    docTitleText: 'text-[#0F1D44]',
    docCodeBg: 'bg-[#0F1D44]',
    docCodeText: 'text-sky-200',
    metaBg: 'bg-[#F4F7FD]',
    metaBorder: 'border-[#CFDCEF]',
    metaLabel: 'text-[#0F1D44]',
    tableHeadBg: 'bg-[#0F1D44]',
    tableHeadText: 'text-white',
    tableHeadBorder: 'border-sky-400',
    tableStripeBg: 'bg-[#F7F9FE]',
    tableBorder: 'border-slate-200',
    totalBoxBg: 'bg-[#F4F7FD]',
    totalBoxBorder: 'border-[#CFDCEF]',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-[#0F1D44]',
    totalGrandText: 'text-sky-200',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-[#F4F7FD]/70',
    warrantyBorder: 'border-[#CFDCEF]',
    warrantyTitle: 'text-[#0F1D44]',
  },

  slate_minimal: {
    layout: 'swiss_minimal',
    primaryHex: '#334155',
    secondaryHex: '#64748B',
    accentHex: '#334155',
    surfaceTint: 'bg-slate-50',
    crestBg: '#F8FAFC',
    crestStroke: '#334155',
    crestText: '#1E293B',
    headerBg: 'bg-white',
    headerText: 'text-slate-900',
    headerSubText: 'text-slate-500',
    headerRule: 'border-slate-400',
    topBarClass: 'bg-slate-700',
    docTitleText: 'text-slate-800',
    docCodeBg: 'bg-slate-800',
    docCodeText: 'text-white',
    metaBg: 'bg-slate-50/70',
    metaBorder: 'border-slate-200',
    metaLabel: 'text-slate-500',
    tableHeadBg: 'bg-slate-800',
    tableHeadText: 'text-white',
    tableHeadBorder: 'border-slate-800',
    tableStripeBg: 'bg-slate-50/60',
    tableBorder: 'border-slate-200',
    totalBoxBg: 'bg-slate-50',
    totalBoxBorder: 'border-slate-300',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-slate-800',
    totalGrandText: 'text-slate-200',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-slate-50',
    warrantyBorder: 'border-slate-200',
    warrantyTitle: 'text-slate-800',
  },

  emerald_tech: {
    layout: 'split_asymmetric',
    primaryHex: '#065F46',
    secondaryHex: '#0D9488',
    accentHex: '#059669',
    surfaceTint: 'bg-[#F2FBF7]',
    crestBg: '#065F46',
    crestStroke: '#6EE7B7',
    crestText: '#FFFFFF',
    headerBg: 'bg-white',
    headerText: 'text-[#064E3B]',
    headerSubText: 'text-slate-600',
    headerRule: 'border-emerald-700/25',
    topBarClass: 'bg-gradient-to-l from-[#064E3B] via-[#065F46] to-[#0D9488]',
    docTitleText: 'text-[#065F46]',
    docCodeBg: 'bg-[#065F46]',
    docCodeText: 'text-white',
    metaBg: 'bg-[#F3FAF7]',
    metaBorder: 'border-[#BFE4D5]',
    metaLabel: 'text-[#065F46]',
    tableHeadBg: 'bg-[#065F46]',
    tableHeadText: 'text-white',
    tableHeadBorder: 'border-[#047857]',
    tableStripeBg: 'bg-[#F7FCF9]',
    tableBorder: 'border-emerald-100',
    totalBoxBg: 'bg-[#F3FAF7]',
    totalBoxBorder: 'border-[#BFE4D5]',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-[#064E3B]',
    totalGrandText: 'text-emerald-100',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-slate-50',
    warrantyBorder: 'border-slate-200',
    warrantyTitle: 'text-[#065F46]',
  },

  bilingual_pro: {
    layout: 'bilingual_official',
    primaryHex: '#0C4A6E',
    secondaryHex: '#0369A1',
    accentHex: '#0C4A6E',
    surfaceTint: 'bg-[#F3F8FC]',
    crestBg: '#0C4A6E',
    crestStroke: '#7DD3FC',
    crestText: '#FFFFFF',
    headerBg: 'bg-[#F7FBFE]',
    headerText: 'text-[#082F49]',
    headerSubText: 'text-slate-600',
    headerRule: 'border-[#0C4A6E]',
    topBarClass: 'bg-[#0C4A6E]',
    docTitleText: 'text-[#0C4A6E]',
    docCodeBg: 'bg-[#0C4A6E]',
    docCodeText: 'text-white',
    metaBg: 'bg-white',
    metaBorder: 'border-[#0C4A6E]/35',
    metaLabel: 'text-[#0C4A6E]',
    tableHeadBg: 'bg-[#0C4A6E]',
    tableHeadText: 'text-white',
    tableHeadBorder: 'border-[#082F49]',
    tableStripeBg: 'bg-[#F7FBFE]',
    tableBorder: 'border-[#CBDCE9]',
    totalBoxBg: 'bg-[#F7FBFE]',
    totalBoxBorder: 'border-[#0C4A6E]/45',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-[#0C4A6E]',
    totalGrandText: 'text-sky-100',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-[#F7FBFE]',
    warrantyBorder: 'border-[#CBDCE9]',
    warrantyTitle: 'text-[#0C4A6E]',
    isFramedPage: true,
    frameColor: 'border-[#0C4A6E]',
  },

  // Dedicated Compact A5 Invoice Designs (148mm × 210mm)
  a5_official: {
    layout: 'mtc_signature',
    primaryHex: '#0E4B8A',
    secondaryHex: '#991B1B',
    accentHex: '#0E4B8A',
    surfaceTint: 'bg-[#F8FAFC]',
    crestBg: '#FFFFFF',
    crestStroke: '#0E4B8A',
    crestText: '#0E4B8A',
    headerBg: 'bg-white',
    headerText: 'text-[#0E4B8A]',
    headerSubText: 'text-slate-600',
    headerRule: 'border-slate-300',
    topBarClass: 'bg-[#0E4B8A]',
    docTitleText: 'text-[#0E4B8A]',
    docCodeBg: 'bg-[#0E4B8A]',
    docCodeText: 'text-white',
    metaBg: 'bg-white',
    metaBorder: 'border-slate-300',
    metaLabel: 'text-[#0E4B8A]',
    tableHeadBg: 'bg-slate-100',
    tableHeadText: 'text-slate-900',
    tableHeadBorder: 'border-slate-400',
    tableStripeBg: 'bg-slate-50/40',
    tableBorder: 'border-slate-300',
    totalBoxBg: 'bg-white',
    totalBoxBorder: 'border-slate-300',
    totalLabelText: 'text-slate-700',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-slate-900',
    totalGrandText: 'text-slate-200',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-white',
    warrantyBorder: 'border-slate-200',
    warrantyTitle: 'text-slate-800',
  },

  a5_minimal: {
    layout: 'swiss_minimal',
    primaryHex: '#334155',
    secondaryHex: '#64748B',
    accentHex: '#334155',
    surfaceTint: 'bg-white',
    crestBg: '#FFFFFF',
    crestStroke: '#334155',
    crestText: '#0F172A',
    headerBg: 'bg-white',
    headerText: 'text-slate-900',
    headerSubText: 'text-slate-500',
    headerRule: 'border-slate-300',
    topBarClass: 'bg-slate-700',
    docTitleText: 'text-slate-900',
    docCodeBg: 'bg-slate-800',
    docCodeText: 'text-white',
    metaBg: 'bg-white',
    metaBorder: 'border-slate-200',
    metaLabel: 'text-slate-600',
    tableHeadBg: 'bg-slate-100',
    tableHeadText: 'text-slate-900',
    tableHeadBorder: 'border-slate-300',
    tableStripeBg: 'bg-slate-50/30',
    tableBorder: 'border-slate-200',
    totalBoxBg: 'bg-white',
    totalBoxBorder: 'border-slate-300',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-slate-900',
    totalGrandText: 'text-slate-200',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-white',
    warrantyBorder: 'border-slate-200',
    warrantyTitle: 'text-slate-800',
  },

  a5_express: {
    layout: 'bilingual_official',
    primaryHex: '#065F46',
    secondaryHex: '#0D9488',
    accentHex: '#059669',
    surfaceTint: 'bg-white',
    crestBg: '#065F46',
    crestStroke: '#A7F3D0',
    crestText: '#FFFFFF',
    headerBg: 'bg-white',
    headerText: 'text-[#064E3B]',
    headerSubText: 'text-slate-600',
    headerRule: 'border-emerald-700/40',
    topBarClass: 'bg-[#065F46]',
    docTitleText: 'text-[#065F46]',
    docCodeBg: 'bg-[#065F46]',
    docCodeText: 'text-white',
    metaBg: 'bg-white',
    metaBorder: 'border-emerald-200',
    metaLabel: 'text-[#065F46]',
    tableHeadBg: 'bg-emerald-50/60',
    tableHeadText: 'text-[#064E3B]',
    tableHeadBorder: 'border-emerald-700/50',
    tableStripeBg: 'bg-slate-50/30',
    tableBorder: 'border-slate-200',
    totalBoxBg: 'bg-white',
    totalBoxBorder: 'border-emerald-200',
    totalLabelText: 'text-slate-600',
    totalValueText: 'text-slate-900',
    totalGrandBg: 'bg-[#064E3B]',
    totalGrandText: 'text-emerald-100',
    totalGrandAmount: 'text-white',
    warrantyBg: 'bg-white',
    warrantyBorder: 'border-slate-200',
    warrantyTitle: 'text-[#065F46]',
  },
};

export type QuotationThemeId = 'emerald_gold' | 'royal_proposal' | 'oman_classic' | 'swiss_proposal';

export interface QuotationThemeOption {
  id: QuotationThemeId;
  nameAr: string;
  swatch: string;
  crestBg: string;
  crestStroke: string;
  crestText: string;
  bannerBg: string;
  bannerAccentBar: string;
  bannerTitle: string;
  bannerSub: string;
  bannerGoldText: string;
  kpiStripBg: string;
  kpiStripBorder: string;
  kpiAccent: string;
  clientCardBg: string;
  clientCardBorder: string;
  tableHeadBg: string;
  tableHeadText: string;
  tableHeadBorder: string;
  tableStripeBg: string;
  totalCardBg: string;
  totalCardBorder: string;
  grandBarBg: string;
  grandBarText: string;
  grandAmountText: string;
  termsBg: string;
  termsBorder: string;
  termsTitle: string;
  isLightBanner?: boolean;
}

export const QUOTATION_THEMES: QuotationThemeOption[] = [
  {
    id: 'emerald_gold',
    nameAr: 'رسمي هادئ (أخضر خفيف)',
    swatch: 'bg-gradient-to-r from-[#0F766E] to-[#94A3B8]',
    crestBg: '#FFFFFF',
    crestStroke: '#0F766E',
    crestText: '#0F766E',
    bannerBg: 'bg-white',
    bannerAccentBar: 'bg-[#0F766E]',
    bannerTitle: 'text-slate-900',
    bannerSub: 'text-slate-500',
    bannerGoldText: 'text-[#0F766E]',
    kpiStripBg: 'bg-white',
    kpiStripBorder: 'border-slate-300',
    kpiAccent: 'text-slate-900',
    clientCardBg: 'bg-white',
    clientCardBorder: 'border-slate-300',
    tableHeadBg: 'bg-slate-50',
    tableHeadText: 'text-slate-900',
    tableHeadBorder: 'border-slate-700',
    tableStripeBg: 'bg-[#fcfcfd]',
    totalCardBg: 'bg-white',
    totalCardBorder: 'border-slate-300',
    grandBarBg: 'bg-slate-50 border-t-2 border-slate-800',
    grandBarText: 'text-slate-700',
    grandAmountText: 'text-slate-950',
    termsBg: 'bg-white',
    termsBorder: 'border-slate-300',
    termsTitle: 'text-slate-900',
    isLightBanner: true,
  },
  {
    id: 'royal_proposal',
    nameAr: 'مؤسسي أزرق هادئ',
    swatch: 'bg-gradient-to-r from-[#1E3A8A] to-[#94A3B8]',
    crestBg: '#FFFFFF',
    crestStroke: '#1E3A8A',
    crestText: '#1E3A8A',
    bannerBg: 'bg-white',
    bannerAccentBar: 'bg-[#1E3A8A]',
    bannerTitle: 'text-slate-900',
    bannerSub: 'text-slate-500',
    bannerGoldText: 'text-[#1E3A8A]',
    kpiStripBg: 'bg-white',
    kpiStripBorder: 'border-slate-300',
    kpiAccent: 'text-slate-900',
    clientCardBg: 'bg-white',
    clientCardBorder: 'border-slate-300',
    tableHeadBg: 'bg-slate-50',
    tableHeadText: 'text-slate-900',
    tableHeadBorder: 'border-slate-700',
    tableStripeBg: 'bg-[#fcfcfd]',
    totalCardBg: 'bg-white',
    totalCardBorder: 'border-slate-300',
    grandBarBg: 'bg-slate-50 border-t-2 border-slate-800',
    grandBarText: 'text-slate-700',
    grandAmountText: 'text-slate-950',
    termsBg: 'bg-white',
    termsBorder: 'border-slate-300',
    termsTitle: 'text-slate-900',
    isLightBanner: true,
  },
  {
    id: 'oman_classic',
    nameAr: 'كلاسيكي رسمي خفيف',
    swatch: 'bg-gradient-to-r from-[#7F1D1D] to-[#CBD5E1]',
    crestBg: '#FFFFFF',
    crestStroke: '#7F1D1D',
    crestText: '#7F1D1D',
    bannerBg: 'bg-white',
    bannerAccentBar: 'bg-[#7F1D1D]',
    bannerTitle: 'text-slate-900',
    bannerSub: 'text-slate-500',
    bannerGoldText: 'text-[#7F1D1D]',
    kpiStripBg: 'bg-white',
    kpiStripBorder: 'border-slate-300',
    kpiAccent: 'text-slate-900',
    clientCardBg: 'bg-white',
    clientCardBorder: 'border-slate-300',
    tableHeadBg: 'bg-slate-50',
    tableHeadText: 'text-slate-900',
    tableHeadBorder: 'border-slate-700',
    tableStripeBg: 'bg-[#fcfcfd]',
    totalCardBg: 'bg-white',
    totalCardBorder: 'border-slate-300',
    grandBarBg: 'bg-slate-50 border-t-2 border-slate-800',
    grandBarText: 'text-slate-700',
    grandAmountText: 'text-slate-950',
    termsBg: 'bg-white',
    termsBorder: 'border-slate-300',
    termsTitle: 'text-slate-900',
    isLightBanner: true,
  },
  {
    id: 'swiss_proposal',
    nameAr: 'معماري أبيض وأسود (سويسري)',
    swatch: 'bg-neutral-800',
    crestBg: '#FFFFFF',
    crestStroke: '#171717',
    crestText: '#171717',
    bannerBg: 'bg-white',
    bannerAccentBar: 'bg-neutral-800',
    bannerTitle: 'text-neutral-950',
    bannerSub: 'text-neutral-500',
    bannerGoldText: 'text-neutral-700',
    kpiStripBg: 'bg-white',
    kpiStripBorder: 'border-neutral-300',
    kpiAccent: 'text-neutral-950',
    clientCardBg: 'bg-white',
    clientCardBorder: 'border-neutral-300',
    tableHeadBg: 'bg-neutral-50',
    tableHeadText: 'text-neutral-900',
    tableHeadBorder: 'border-neutral-800',
    tableStripeBg: 'bg-[#fcfcfd]',
    totalCardBg: 'bg-white',
    totalCardBorder: 'border-neutral-300',
    grandBarBg: 'bg-neutral-50 border-t-2 border-neutral-900',
    grandBarText: 'text-neutral-700',
    grandAmountText: 'text-neutral-950',
    termsBg: 'bg-white',
    termsBorder: 'border-neutral-300',
    termsTitle: 'text-neutral-900',
    isLightBanner: true,
  },
];

// Arabic number-to-words (تفقيط المبلغ بالريال العماني والبيسة)
function convertUnder1000Arabic(n: number): string {
  if (n <= 0) return '';
  const ones = [
    '',
    'واحد',
    'اثنان',
    'ثلاثة',
    'أربعة',
    'خمسة',
    'ستة',
    'سبعة',
    'ثمانية',
    'تسعة',
    'عشرة',
    'أحد عشر',
    'اثنا عشر',
    'ثلاثة عشر',
    'أربعة عشر',
    'خمسة عشر',
    'ستة عشر',
    'سبعة عشر',
    'ثمانية عشر',
    'تسعة عشر',
  ];
  const tens = [
    '',
    '',
    'عشرون',
    'ثلاثون',
    'أربعون',
    'خمسون',
    'ستون',
    'سبعون',
    'ثمانون',
    'تسعون',
  ];
  const hundreds = [
    '',
    'مائة',
    'مائتان',
    'ثلاثمائة',
    'أربعمائة',
    'خمسمائة',
    'ستمائة',
    'سبعمائة',
    'ثمانمائة',
    'تسعمائة',
  ];

  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(hundreds[h]);
  if (rem > 0) {
    if (rem < 20) {
      parts.push(ones[rem]);
    } else {
      const u = rem % 10;
      const t = Math.floor(rem / 10);
      if (u > 0) {
        parts.push(`${ones[u]} و${tens[t]}`);
      } else {
        parts.push(tens[t]);
      }
    }
  }
  return parts.join(' و');
}

function integerToArabicWords(num: number): string {
  const n = Math.floor(Math.abs(num));
  if (n === 0) return 'صفر';
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;

  const parts: string[] = [];
  if (millions > 0) {
    if (millions === 1) parts.push('مليون');
    else if (millions === 2) parts.push('مليونان');
    else if (millions <= 10) parts.push(`${convertUnder1000Arabic(millions)} ملايين`);
    else parts.push(`${convertUnder1000Arabic(millions)} مليون`);
  }
  if (thousands > 0) {
    if (thousands === 1) parts.push('ألف');
    else if (thousands === 2) parts.push('ألفان');
    else if (thousands <= 10) parts.push(`${convertUnder1000Arabic(thousands)} آلاف`);
    else parts.push(`${convertUnder1000Arabic(thousands)} ألف`);
  }
  if (rest > 0) {
    parts.push(convertUnder1000Arabic(rest));
  }
  return parts.join(' و');
}

export function amountToArabicOMR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const totalBaisa = Math.round(safe * 1000);
  const rials = Math.floor(totalBaisa / 1000);
  const baisa = totalBaisa % 1000;

  if (rials === 0 && baisa === 0) return 'صفر ريال عماني';

  const rialUnit = (r: number) => {
    const mod100 = r % 100;
    if (r === 1) return 'ريال عماني واحد';
    if (r === 2) return 'ريالان عمانيان';
    if (mod100 >= 3 && mod100 <= 10) return `${integerToArabicWords(r)} ريالات عمانية`;
    return `${integerToArabicWords(r)} ريالاً عمانياً`;
  };

  const parts: string[] = [];
  if (rials > 0) parts.push(rialUnit(rials));
  if (baisa > 0) parts.push(`${integerToArabicWords(baisa)} بيسة`);

  return `${parts.join(' و')} فقط لا غير`;
}

// English number-to-words (OMR & Baisas)
function convertUnder1000English(n: number): string {
  if (n <= 0) return '';
  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(`${ones[h]} Hundred`);
  if (rem > 0) {
    if (rem < 20) {
      parts.push(ones[rem]);
    } else {
      const t = Math.floor(rem / 10);
      const u = rem % 10;
      parts.push(u > 0 ? `${tens[t]}-${ones[u]}` : tens[t]);
    }
  }
  return parts.join(' ');
}

function integerToEnglishWords(num: number): string {
  const n = Math.floor(Math.abs(num));
  if (n === 0) return 'Zero';
  const billions = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;

  const parts: string[] = [];
  if (billions > 0) parts.push(`${convertUnder1000English(billions)} Billion`);
  if (millions > 0) parts.push(`${convertUnder1000English(millions)} Million`);
  if (thousands > 0) parts.push(`${convertUnder1000English(thousands)} Thousand`);
  if (rest > 0) parts.push(convertUnder1000English(rest));
  return parts.join(' ');
}

export function amountToEnglishOMR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const totalBaisa = Math.round(safe * 1000);
  const rials = Math.floor(totalBaisa / 1000);
  const baisa = totalBaisa % 1000;

  if (rials === 0 && baisa === 0) return 'Zero Omani Rials Only';

  const parts: string[] = [];
  if (rials > 0) {
    parts.push(`${integerToEnglishWords(rials)} ${rials === 1 ? 'Omani Rial' : 'Omani Rials'}`);
  }
  if (baisa > 0) {
    parts.push(`${integerToEnglishWords(baisa)} ${baisa === 1 ? 'Baisa' : 'Baisas'}`);
  }

  return `${parts.join(' and ')} Only`;
}

/**
 * Iconic MTC Circuit-Board Logo inspired by Modern Technology Center's official letterhead.
 * Always displays full "MTC" clearly inside a microchip ring with horizontal circuit traces.
 */
export const MtcCircuitLogo: React.FC<{
  stroke?: string;
  accent?: string;
  bg?: string;
  textColor?: string;
  width?: number;
}> = ({
  stroke = '#1E293B',
  accent = '#0E4B8A',
  bg = '#FFFFFF',
  textColor = '#0E4B8A',
  width = 112,
}) => {
  const height = Math.round(width * 0.43);
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 140 60"
      fill="none"
      aria-label="MTC Logo"
      className="shrink-0"
    >
      {/* Left circuit traces */}
      <path d="M8 18H33L42 25" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16 30H40" stroke={accent} strokeWidth="2.1" strokeLinecap="round" />
      <path d="M8 42H33L42 35" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 10H38L48 20" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 50H38L48 40" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="7" cy="18" r="2.7" fill={bg} stroke={stroke} strokeWidth="1.8" />
      <circle cx="14" cy="30" r="2.7" fill={accent} />
      <circle cx="7" cy="42" r="2.7" fill={bg} stroke={stroke} strokeWidth="1.8" />
      <circle cx="20" cy="10" r="2.2" fill={stroke} />
      <circle cx="20" cy="50" r="2.2" fill={stroke} />

      {/* Right circuit traces */}
      <path d="M132 18H107L98 25" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M124 30H100" stroke={accent} strokeWidth="2.1" strokeLinecap="round" />
      <path d="M132 42H107L98 35" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M118 10H102L92 20" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M118 50H102L92 40" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="133" cy="18" r="2.7" fill={bg} stroke={stroke} strokeWidth="1.8" />
      <circle cx="126" cy="30" r="2.7" fill={accent} />
      <circle cx="133" cy="42" r="2.7" fill={bg} stroke={stroke} strokeWidth="1.8" />
      <circle cx="120" cy="10" r="2.2" fill={stroke} />
      <circle cx="120" cy="50" r="2.2" fill={stroke} />

      {/* Center Microchip Ring */}
      <circle cx="70" cy="30" r="24" fill={bg} stroke={stroke} strokeWidth="3.2" />
      <circle cx="70" cy="30" r="19" fill={bg} stroke={accent} strokeWidth="1.5" />

      {/* Crisp "MTC" Monogram */}
      <text
        x="70"
        y="34.5"
        textAnchor="middle"
        fill={textColor}
        fontFamily='"IBM Plex Mono", "Segoe UI", Arial, sans-serif'
        fontWeight="800"
        fontSize="14.5"
        letterSpacing="0.8"
      >
        MTC
      </text>
    </svg>
  );
};

/**
 * Compact Square MTC Crest Emblem for Banner & Official Templates (explicitly renders full "MTC").
 */
export const MtcBrandCrest: React.FC<{
  bg: string;
  stroke: string;
  text: string;
  size?: number;
}> = ({ bg, stroke, text, size = 56 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    aria-label="MTC Brand Emblem"
    className="shrink-0"
  >
    <rect x="2" y="2" width="60" height="60" rx="12" fill={bg} stroke={stroke} strokeWidth="2.2" />
    <rect
      x="6.5"
      y="6.5"
      width="51"
      height="51"
      rx="8.5"
      stroke={stroke}
      strokeOpacity="0.45"
      strokeWidth="1"
    />
    {/* Subtle circuit pin accents */}
    <path d="M12 16H22M42 16H52M12 48H22M42 48H52" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.7" />
    <circle cx="24" cy="16" r="1.6" fill={stroke} />
    <circle cx="40" cy="16" r="1.6" fill={stroke} />
    <circle cx="24" cy="48" r="1.6" fill={stroke} />
    <circle cx="40" cy="48" r="1.6" fill={stroke} />
    {/* Clear Full MTC Text */}
    <text
      x="32"
      y="37"
      textAnchor="middle"
      fill={text}
      fontFamily='"IBM Plex Mono", "Segoe UI", Arial, sans-serif'
      fontWeight="800"
      fontSize="17"
      letterSpacing="1"
    >
      MTC
    </text>
  </svg>
);

export const StationeryFooterBar: React.FC<{ accentBorderClass?: string }> = ({
  accentBorderClass = 'border-slate-200',
}) => (
  <div
    className={`mt-5 pt-2.5 border-t ${accentBorderClass} flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500`}
  >
    <span className="font-semibold text-slate-700">
      {SHOP_INFO.legalNameAr} · {SHOP_INFO.crLabelAr} · VAT: {SHOP_INFO.vatNumber}
    </span>
    <span dir="ltr" className="font-mono tabular-nums text-slate-600">
      Tel: {SHOP_INFO.phonesLine} · {SHOP_INFO.bankAccountOab}
    </span>
  </div>
);
