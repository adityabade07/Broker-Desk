import { formatINR, formatINRCompact } from "./property";
import type { PropertyRow } from "./search";
import { istToday } from "./vacancy";

export type ShareLang = "en" | "hi" | "mr";
export type ShareListingMode = "ALL" | "RENT" | "SALE";

export const SHARE_LANGUAGES: { code: ShareLang; label: string; native: string }[] = [
  { code: "en", label: "English", native: "English" },
  { code: "hi", label: "Hindi", native: "हिन्दी" },
  { code: "mr", label: "Marathi", native: "मराठी" },
];

export interface ShareMessageOptions {
  lang: ShareLang;
  customerName?: string;
  brokerName?: string;
  listingMode?: ShareListingMode;
  hideFlatNumber?: boolean;
  now?: Date;
}

interface LocaleStrings {
  greeting: (name?: string) => string;
  intro: string;
  refCode: string;
  location: string;
  building: string;
  wingPrefix: string;
  floor: (f: number) => string;
  flatNo: (n: string) => string;
  area: string;
  carpetWord: string;
  builtUpWord: string;
  sqft: string;
  furnishing: string;
  furnishingValues: Record<string, string>;
  parking: string;
  amenities: string;
  rent: string;
  perMonth: string;
  deposit: string;
  maintenance: string;
  preferredTenant: string;
  salePrice: string;
  negotiable: string;
  terms: string;
  availability: string;
  availableNow: string;
  availableFrom: (date: string) => string;
  underNegotiation: string;
  currentlyOccupied: string;
  temporarilyUnavailable: string;
  notAvailable: string;
  mapsLink: string;
  closing: string;
  regards: (broker: string) => string;
}

const LOCALES: Record<ShareLang, LocaleStrings> = {
  en: {
    greeting: name => (name ? `Hello ${name},` : "Hello,"),
    intro: "Thank you for your enquiry. Here are the property details:",
    refCode: "Ref",
    location: "Location",
    building: "Building",
    wingPrefix: "Wing ",
    floor: f => (f === 0 ? "Ground Floor" : `Floor ${f}`),
    flatNo: n => `Flat ${n}`,
    area: "Area",
    carpetWord: "carpet",
    builtUpWord: "built-up",
    sqft: "sq. ft.",
    furnishing: "Furnishing",
    furnishingValues: { UNFURNISHED: "Unfurnished", SEMI_FURNISHED: "Semi-furnished", FULLY_FURNISHED: "Fully furnished" },
    parking: "Parking",
    amenities: "Amenities",
    rent: "Rent",
    perMonth: "/month",
    deposit: "Deposit",
    maintenance: "Maintenance",
    preferredTenant: "Preferred Tenant",
    salePrice: "Sale Price",
    negotiable: "Negotiable",
    terms: "Terms",
    availability: "Availability",
    availableNow: "Available immediately",
    availableFrom: d => `Available from ${d}`,
    underNegotiation: "Under negotiation",
    currentlyOccupied: "Currently occupied (enquire for move-in date)",
    temporarilyUnavailable: "Temporarily on hold",
    notAvailable: "Currently not available",
    mapsLink: "Location Map",
    closing: "Please let me know if you would like to schedule a site visit or see photos/videos.",
    regards: b => `Regards,\n${b}`,
  },
  hi: {
    greeting: name => (name ? `नमस्ते ${name} जी,` : "नमस्ते,"),
    intro: "आपकी प्रॉपर्टी पूछताछ के लिए धन्यवाद। प्रॉपर्टी का विवरण नीचे दिया गया है:",
    refCode: "कोड",
    location: "पता",
    building: "बिल्डिंग",
    wingPrefix: "विंग ",
    floor: f => (f === 0 ? "ग्राउंड फ्लोर" : `मंजिल ${f}`),
    flatNo: n => `फ्लैट ${n}`,
    area: "एरिया",
    carpetWord: "कार्पेट",
    builtUpWord: "बिल्ट-अप",
    sqft: "वर्ग फुट",
    furnishing: "फर्निशिंग",
    furnishingValues: { UNFURNISHED: "अनफर्निश्ड", SEMI_FURNISHED: "सेमी-फर्निश्ड", FULLY_FURNISHED: "फुली फर्निश्ड" },
    parking: "पार्किंग",
    amenities: "सुविधाएं",
    rent: "किराया",
    perMonth: "/माह",
    deposit: "डिपॉजिट",
    maintenance: "मेंटेनेंस",
    preferredTenant: "प्राथमिकता",
    salePrice: "बिक्री मूल्य",
    negotiable: "मोलभाव संभव",
    terms: "शर्तें",
    availability: "उपलब्धता",
    availableNow: "तुरंत उपलब्ध",
    availableFrom: d => `${d} से उपलब्ध`,
    underNegotiation: "बातचीत जारी है",
    currentlyOccupied: "वर्तमान में किरायेदार है (तारीख के लिए संपर्क करें)",
    temporarilyUnavailable: "अस्थायी रूप से होल्ड पर",
    notAvailable: "वर्तमान में उपलब्ध नहीं है",
    mapsLink: "गूगल मैप्स",
    closing: "साइट विज़िट तय करने या फोटो/वीडियो देखने के लिए कृपया बताएं।",
    regards: b => `सादर,\n${b}`,
  },
  mr: {
    greeting: name => (name ? `नमस्कार ${name},` : "नमस्कार,"),
    intro: "तुमच्या प्रॉपर्टी चौकशीबद्दल धन्यवाद. प्रॉपर्टीचा तपशील खालीलप्रमाणे आहे:",
    refCode: "कोड",
    location: "पत्ता",
    building: "बिल्डिंग",
    wingPrefix: "विंग ",
    floor: f => (f === 0 ? "तळमजला" : `मजला ${f}`),
    flatNo: n => `फ्लॅट ${n}`,
    area: "एरिया",
    carpetWord: "कार्पेट",
    builtUpWord: "बिल्ट-अप",
    sqft: "चौ. फूट",
    furnishing: "फर्निशिंग",
    furnishingValues: { UNFURNISHED: "अनफर्निश्ड", SEMI_FURNISHED: "सेमी-फर्निश्ड", FULLY_FURNISHED: "फुली फर्निश्ड" },
    parking: "पार्किंग",
    amenities: "सुविधा",
    rent: "भाडे",
    perMonth: "/महिना",
    deposit: "डिपॉझिट",
    maintenance: "मेंटेनन्स",
    preferredTenant: "प्राधान्य",
    salePrice: "विक्री किंमत",
    negotiable: "चर्चा करता येईल",
    terms: "अटी",
    availability: "उपलब्धता",
    availableNow: "तत्काळ उपलब्ध",
    availableFrom: d => `${d} पासून उपलब्ध`,
    underNegotiation: "बोलणी सुरू आहेत",
    currentlyOccupied: "सध्या भाडेकरू आहे (तारखेसाठी संपर्क साधा)",
    temporarilyUnavailable: "तात्पुरते होल्डवर",
    notAvailable: "सध्या उपलब्ध नाही",
    mapsLink: "गुगल मॅप्स",
    closing: "प्रॉपर्टी प्रत्यक्ष पाहण्यासाठी (Site Visit) किंवा फोटो/व्हिडिओसाठी कृपया संपर्क साधा.",
    regards: b => `आपला नम्र,\n${b}`,
  },
};

const fmtShareDate = (ymd: string, lang: ShareLang) =>
  new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : lang === "mr" ? "mr-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(ymd + "T00:00:00Z"));

function availabilityLine(p: PropertyRow, listings: PropertyRow["listings"], L: LocaleStrings, lang: ShareLang, today: string): string {
  if (p.isNotAvailable) return L.notAvailable;
  if (listings.length && listings.every(l => l.status === "TEMPORARILY_UNAVAILABLE")) return L.temporarilyUnavailable;
  if (p.tenancy) {
    return p.tenancy.expectedMoveOut ? L.availableFrom(fmtShareDate(p.tenancy.expectedMoveOut, lang)) : L.currentlyOccupied;
  }
  const dated = listings.map(l => l.availableFrom).filter((d): d is string => !!d && d > today).sort()[0];
  if (dated) return L.availableFrom(fmtShareDate(dated, lang));
  if (listings.some(l => l.status === "UNDER_NEGOTIATION")) return `${L.availableNow} (${L.underNegotiation})`;
  return L.availableNow;
}

/**
 * Formats a clean, customer-safe WhatsApp property summary in English, Hindi, or Marathi.
 * Intentionally excludes private owner contact details, tenant contact details, and internal broker notes.
 */
export function formatPropertyWhatsAppMessage(p: PropertyRow, opts: ShareMessageOptions): string {
  const lang = opts.lang, L = LOCALES[lang], today = istToday(opts.now);
  const name = opts.customerName?.trim() || undefined;
  const broker = opts.brokerName?.trim() || "Broker Desk";
  const mode = opts.listingMode ?? "ALL";

  const openListings = p.listings.filter(l => l.status !== "CLOSED" && (mode === "ALL" || l.type === mode));
  const rent = openListings.find(l => l.type === "RENT");
  const sale = openListings.find(l => l.type === "SALE");

  const lines: string[] = [L.greeting(name), "", L.intro, ""];

  lines.push(`*${p.bhk} – ${p.societyName}, ${p.subAreaName}* (${L.refCode}: ${p.code})`);

  const fullAddress = p.societyAddress
    ? `${p.societyAddress}${p.pincode ? ` - ${p.pincode}` : ""}`
    : `${p.subAreaName}, ${p.areaName}`;
  lines.push(`${L.location}: ${fullAddress}`);

  const unitParts = [
    p.wingName ? `${p.buildingName} / ${L.wingPrefix}${p.wingName}` : p.buildingName,
    L.floor(p.floor),
    ...(!opts.hideFlatNumber ? [L.flatNo(p.flatNumber)] : []),
  ];
  lines.push(`${L.building}: ${unitParts.join(" · ")}`);

  if (p.carpetSqft && p.builtUpSqft) {
    lines.push(`${L.area}: ${p.carpetSqft} ${L.sqft} ${L.carpetWord} (${p.builtUpSqft} ${L.sqft} ${L.builtUpWord})`);
  } else if (p.carpetSqft) {
    lines.push(`${L.area}: ${p.carpetSqft} ${L.sqft} (${L.carpetWord})`);
  } else if (p.builtUpSqft) {
    lines.push(`${L.area}: ${p.builtUpSqft} ${L.sqft} (${L.builtUpWord})`);
  }

  if (p.furnishing) lines.push(`${L.furnishing}: ${L.furnishingValues[p.furnishing] ?? p.furnishing}`);
  if (p.parking) lines.push(`${L.parking}: ${p.parking}`);
  if (p.amenities?.length) lines.push(`${L.amenities}: ${p.amenities.join(", ")}`);
  lines.push(`${L.availability}: ${availabilityLine(p, openListings, L, lang, today)}`);

  if (rent) {
    lines.push("");
    lines.push(`${L.rent}: ${formatINR(rent.price)}${L.perMonth}${rent.isNegotiable ? ` (${L.negotiable})` : ""}`);
    const extras: string[] = [];
    if (rent.deposit !== undefined && rent.deposit !== null) extras.push(`${L.deposit}: ${formatINR(rent.deposit)}`);
    if (rent.maintenance !== undefined && rent.maintenance !== null) extras.push(`${L.maintenance}: ${formatINR(rent.maintenance)}${L.perMonth}`);
    if (extras.length) lines.push(extras.join(" | "));
    if (rent.tenantPreference) lines.push(`${L.preferredTenant}: ${rent.tenantPreference}`);
    if (rent.terms) lines.push(`${L.terms}: ${rent.terms}`);
  }

  if (sale) {
    lines.push("");
    const compact = formatINRCompact(sale.price);
    const full = formatINR(sale.price);
    lines.push(`${L.salePrice}: ${compact !== full ? `${compact} (${full})` : full}${sale.isNegotiable ? ` (${L.negotiable})` : ""}`);
    if (sale.terms) lines.push(`${L.terms}: ${sale.terms}`);
  }

  if (p.mapsUrl) {
    lines.push("");
    lines.push(`${L.mapsLink}: ${p.mapsUrl}`);
  }

  lines.push("");
  lines.push(L.closing);
  lines.push("");
  lines.push(L.regards(broker));

  return lines.join("\n");
}
