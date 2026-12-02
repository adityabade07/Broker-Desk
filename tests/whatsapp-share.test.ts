import { describe, it, expect } from "vitest";
import { formatPropertyWhatsAppMessage } from "../src/lib/whatsapp-share";
import { normalizeIndianMobile, whatsappLink } from "../src/lib/phone";
import { msg } from "../src/lib/errors";
import type { PropertyRow } from "../src/lib/search";

const now = new Date("2026-11-20T08:30:00Z"); // 20 Nov 2026 IST

const sampleProperty = (o: Partial<PropertyRow> = {}): PropertyRow => ({
  id: "00000000-0000-4000-8000-000000000001",
  code: "PR-000042",
  areaName: "Pune",
  subAreaName: "Wagholi",
  societyName: "Green Valley",
  societyAddress: "Survey 12, Bakori Phata, Wagholi",
  pincode: "412207",
  mapsUrl: "https://maps.app.goo.gl/greenvalley",
  buildingName: "Tower A",
  wingName: "B",
  flatNumber: "302",
  floor: 3,
  bhk: "2BHK",
  carpetSqft: 780,
  builtUpSqft: 1050,
  furnishing: "SEMI_FURNISHED",
  parking: "1 Covered Car",
  amenities: ["Lift", "Gym", "24x7 Security"],
  isNotAvailable: false,
  createdAt: new Date("2026-11-01T00:00:00Z"),
  owners: [{ id: "o1", name: "Secret Owner Name", mobile: "+919876501234" }],
  tenancy: null,
  listings: [
    {
      type: "RENT",
      status: "AVAILABLE",
      price: 25000,
      availableFrom: null,
      deposit: 60000,
      maintenance: 2000,
      isNegotiable: true,
      terms: "11 months agreement",
      tenantPreference: "Family",
    },
    {
      type: "SALE",
      status: "AVAILABLE",
      price: 7500000,
      availableFrom: null,
      isNegotiable: false,
      terms: "Clear title",
    },
  ],
  ...o,
});

describe("multilingual WhatsApp property sharing", () => {
  it("formats complete professional details in English, Hindi, and Marathi without leaking owner/tenant private info", () => {
    const p = sampleProperty({
      tenancy: {
        tenantName: "Secret Tenant Name",
        tenantMobile: "+919123456780",
        status: "NOTICE_GIVEN",
        expectedMoveOut: "2026-12-15",
      },
    });

    const en = formatPropertyWhatsAppMessage(p, { lang: "en", customerName: "Rahul", brokerName: "Asha", now });
    expect(en).toContain("Hello Rahul,");
    expect(en).toContain("*2BHK – Green Valley, Wagholi* (Ref: PR-000042)");
    expect(en).toContain("Location: Survey 12, Bakori Phata, Wagholi - 412207");
    expect(en).toContain("Building: Tower A / Wing B · Floor 3 · Flat 302");
    expect(en).toContain("Area: 780 sq. ft. carpet (1050 sq. ft. built-up)");
    expect(en).toContain("Furnishing: Semi-furnished");
    expect(en).toContain("Parking: 1 Covered Car");
    expect(en).toContain("Amenities: Lift, Gym, 24x7 Security");
    expect(en).toContain("Rent: ₹25,000/month (Negotiable)");
    expect(en).toContain("Deposit: ₹60,000 | Maintenance: ₹2,000/month");
    expect(en).toContain("Sale Price: ₹75 L (₹75,00,000)");
    expect(en).toContain("Availability: Available from 15 Dec 2026");
    expect(en).toContain("Location Map: https://maps.app.goo.gl/greenvalley");
    expect(en).toContain("Asha");
    // Minimal bolding: only the headline uses WhatsApp *...* markers
    expect(en.match(/\*/g)?.length).toBe(2);
    // Privacy guard: never leak owner or tenant contact details
    for (const secret of ["Secret Owner Name", "9876501234", "Secret Tenant Name", "9123456780"]) {
      expect(en).not.toContain(secret);
    }

    const hi = formatPropertyWhatsAppMessage(p, { lang: "hi", customerName: "राहुल", brokerName: "आशा", now });
    expect(hi).toContain("नमस्ते राहुल जी,");
    expect(hi).toContain("*2BHK – Green Valley, Wagholi* (कोड: PR-000042)");
    expect(hi).toContain("फर्निशिंग: सेमी-फर्निश्ड");
    expect(hi).toContain("किराया: ₹25,000/माह (मोलभाव संभव)");
    expect(hi).toContain("बिक्री मूल्य: ₹75 L (₹75,00,000)");
    expect(hi).not.toContain("Secret Owner Name");

    const mr = formatPropertyWhatsAppMessage(p, { lang: "mr", customerName: "रोहित", brokerName: "आशा", now });
    expect(mr).toContain("नमस्कार रोहित,");
    expect(mr).toContain("*2BHK – Green Valley, Wagholi* (कोड: PR-000042)");
    expect(mr).toContain("फर्निशिंग: सेमी-फर्निश्ड");
    expect(mr).toContain("भाडे: ₹25,000/महिना (चर्चा करता येईल)");
    expect(mr).toContain("विक्री किंमत: ₹75 L (₹75,00,000)");
    expect(mr).not.toContain("9876501234");
  });

  it("supports filtering by RENT or SALE only and hiding the exact flat number", () => {
    const p = sampleProperty();
    const rentOnly = formatPropertyWhatsAppMessage(p, { lang: "en", listingMode: "RENT", hideFlatNumber: true, now });
    expect(rentOnly).toContain("Rent: ₹25,000/month");
    expect(rentOnly).not.toContain("Sale Price:");
    expect(rentOnly).not.toContain("Flat 302");
    expect(rentOnly).toContain("Available immediately");

    const saleOnly = formatPropertyWhatsAppMessage(p, { lang: "en", listingMode: "SALE", now });
    expect(saleOnly).toContain("Sale Price:");
    expect(saleOnly).not.toContain("Rent:");
  });

  it("builds a valid WhatsApp link from pasted numbers including invisible WhatsApp directional marks", () => {
    const pasted = "\u202A+91 98765 43210\u202C";
    const norm = normalizeIndianMobile(pasted);
    expect(norm).toBe("+919876543210");
    expect(normalizeIndianMobile("00919876543210")).toBe("+919876543210");
    const link = whatsappLink(norm!, "नमस्कार!");
    expect(link).toBe("https://wa.me/919876543210?text=%E0%A4%A8%E0%A4%AE%E0%A4%B8%E0%A5%8D%E0%A4%95%E0%A4%BE%E0%A4%B0!");
  });

  it("maps follow-up transition and PostgreSQL restrict error codes cleanly", () => {
    expect(msg({ code: "FOLLOWUP_BAD_TRANSITION" })).toContain("follow-up");
    expect(msg({ code: "23001" })).toContain("no longer exists");
  });
});
