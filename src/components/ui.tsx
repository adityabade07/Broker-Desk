import { deriveStatus, istToday } from "@/lib/vacancy";
import { formatINR, formatINRCompact } from "@/lib/property";
import { whatsappLink } from "@/lib/phone";
import { fmtDate } from "@/lib/vacancies";
import { futureListingDate, type PropertyRow } from "@/lib/search";
import Link from "next/link";
import { SharePropertyButton } from "./SharePropertyWhatsApp";
const LABEL: Record<string, [string, string]> = { AVAILABLE_RENT: ["Available for rent", "green"], AVAILABLE_SALE: ["Available for sale", "blue"], AVAILABLE_RENT_AND_SALE: ["Rent & sale", "green"], VACATING_SOON: ["Vacating soon", "orange"],
  OCCUPIED: ["Occupied", "grey"], UNDER_NEGOTIATION: ["Under negotiation", "violet"], TEMPORARILY_UNAVAILABLE: ["Temporarily unavailable", "grey"], NOT_AVAILABLE: ["Not available", "grey"], VACANT: ["Vacant, not listed", "slate"] };
export const flatLabel = (p: PropertyRow) => `${p.societyName} · ${p.buildingName}${p.wingName ? " / " + p.wingName : ""} · Flat ${p.flatNumber}`;
export function StatusBadge({ p }: { p: PropertyRow }) {
  const s = deriveStatus({ isNotAvailable: p.isNotAvailable, listings: p.listings, tenancy: p.tenancy && { status: p.tenancy.status, expectedMoveOut: p.tenancy.expectedMoveOut } }, istToday());
  const [t, c] = LABEL[s]; return <span className={`badge ${c}`}>{t}</span>;
}
export function Contact({ name, mobile, role, text }: { name: string; mobile: string; role: string; text?: string }) {
  return <div className="contact"><div><strong>{name}</strong><small>{role} · {mobile.replace("+91", "+91 ")}</small></div>
    <a className="btn sm" href={`tel:${mobile}`}>Call</a><a className="btn sm wa" href={whatsappLink(mobile, text)} target="_blank" rel="noopener noreferrer">WhatsApp</a></div>;
}
export function Prices({ p }: { p: PropertyRow }) {
  const r = p.listings.find(l => l.type === "RENT" && l.status !== "CLOSED"), s = p.listings.find(l => l.type === "SALE" && l.status !== "CLOSED"), f = futureListingDate(p);
  return <div className="row num">{r && <span className="price">{formatINR(r.price)}<small> /month</small></span>}{s && <span className="price">{formatINRCompact(s.price)}<small> sale</small></span>}{f && <small>available from {fmtDate(f)}</small>}</div>;
}
export function FlatCard({ p, contacts, cover, brokerName }: { p: PropertyRow; contacts: boolean; cover?: string; brokerName?: string }) {
  const o = p.owners[0];
  return <div className="card flat">{cover && <Link href={`/flats/${p.id}`} aria-hidden tabIndex={-1}><img className="cover" src={cover} alt="" loading="lazy" /></Link>}<div className="row between"><h3><Link className="t" href={`/flats/${p.id}`}>{flatLabel(p)}</Link></h3><StatusBadge p={p} /></div>
    <small>{p.subAreaName} · {p.bhk} · Floor {p.floor} · {p.code}</small><Prices p={p} />{contacts && o && <Contact name={o.name} mobile={o.mobile} role="Owner" />}
    {brokerName !== undefined && <div className="row"><SharePropertyButton property={p} brokerName={brokerName} /></div>}</div>;
}
export function Bars({ data }: { data: Record<string, number> }) {
  const e = Object.entries(data), max = Math.max(1, ...e.map(([, v]) => v));
  return e.length ? <div className="bars">{e.map(([k, v]) => <div key={k}><span>{k}</span><div className="bar"><i style={{ width: `${(v / max) * 100}%` }} /></div><b className="num">{v}</b></div>)}</div> : <p className="muted">No data yet</p>;
}
export function Notice({ error, ok }: { error?: string; ok?: string }) {
  return <>{error && <div className="notice err" role="alert">{error}</div>}{ok && <div className="notice good" role="status">{ok}</div>}</>;
}
export const fmtDateTime = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d);
