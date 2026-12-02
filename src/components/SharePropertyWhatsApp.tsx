"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { normalizeIndianMobile, whatsappLink } from "@/lib/phone";
import type { PropertyRow } from "@/lib/search";
import {
  formatPropertyWhatsAppMessage,
  SHARE_LANGUAGES,
  type ShareLang,
  type ShareListingMode,
} from "@/lib/whatsapp-share";

interface Props {
  property: PropertyRow;
  brokerName: string;
  compact?: boolean;
}

export function SharePropertyWhatsApp({ property, brokerName, compact }: Props) {
  const hasRent = property.listings.some(l => l.type === "RENT" && l.status !== "CLOSED");
  const hasSale = property.listings.some(l => l.type === "SALE" && l.status !== "CLOSED");
  const hasBoth = hasRent && hasSale;

  const [mobileInput, setMobileInput] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [lang, setLang] = useState<ShareLang>("en");
  const [listingMode, setListingMode] = useState<ShareListingMode>("ALL");
  const [hideFlatNumber, setHideFlatNumber] = useState(false);
  const [edited, setEdited] = useState(false);
  const [customMessage, setCustomMessage] = useState("");
  const [error, setError] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const [copied, setCopied] = useState(false);
  const mobileRef = useRef<HTMLInputElement>(null);

  const normalized = useMemo(() => normalizeIndianMobile(mobileInput), [mobileInput]);
  const generated = useMemo(
    () =>
      formatPropertyWhatsAppMessage(property, {
        lang,
        customerName,
        brokerName,
        listingMode,
        hideFlatNumber,
      }),
    [property, lang, customerName, brokerName, listingMode, hideFlatNumber]
  );

  const message = edited ? customMessage : generated;

  useEffect(() => {
    if (!edited) setCustomMessage(generated);
  }, [generated, edited]);

  function switchLang(next: ShareLang) {
    setLang(next);
    setEdited(false);
    setStatusNote("");
  }

  function handleSendWhatsApp() {
    setStatusNote("");
    if (!normalized) {
      setError("Enter or paste a valid 10-digit Indian mobile number.");
      mobileRef.current?.focus();
      return;
    }
    setError("");
    const url = whatsappLink(normalized, message);
    window.open(url, "_blank", "noopener,noreferrer");
    setStatusNote(`WhatsApp opened for ${normalized.replace("+91", "+91 ")}`);
    fetch(`/api/flats/${property.id}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerMobile: normalized,
        customerName: customerName.trim() || undefined,
        lang,
      }),
      keepalive: true,
    }).catch(() => {});
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy automatically. Please select and copy the message text.");
    }
  }

  return (
    <div className="stack">
      <div className="form">
        <div>
          <label htmlFor={`cust-mob-${property.id}`}>Customer WhatsApp number</label>
          <input
            ref={mobileRef}
            id={`cust-mob-${property.id}`}
            type="tel"
            inputMode="tel"
            value={mobileInput}
            onChange={e => {
              setMobileInput(e.target.value);
              if (error) setError("");
              if (statusNote) setStatusNote("");
            }}
            placeholder="Paste 10-digit or +91 number…"
            autoComplete="off"
          />
          {mobileInput.trim() && (
            <small style={{ color: normalized ? "var(--green)" : "var(--red)" }}>
              {normalized ? `Ready: ${normalized.replace("+91", "+91 ")}` : "Enter a valid 10-digit Indian mobile number"}
            </small>
          )}
        </div>
        <div>
          <label htmlFor={`cust-name-${property.id}`}>Customer name (optional)</label>
          <input
            id={`cust-name-${property.id}`}
            value={customerName}
            onChange={e => {
              setCustomerName(e.target.value);
              if (edited) setEdited(false);
            }}
            maxLength={100}
            placeholder="e.g. Rahul"
          />
        </div>
      </div>

      <div className="row between" style={{ alignItems: "flex-end" }}>
        <div>
          <label style={{ marginBottom: ".35rem" }}>Message language</label>
          <div className="lang-pills" role="group" aria-label="Select message language">
            {SHARE_LANGUAGES.map(l => (
              <button
                key={l.code}
                type="button"
                className={`btn sm${lang === l.code ? " primary" : ""}`}
                aria-pressed={lang === l.code}
                onClick={() => switchLang(l.code)}
              >
                {l.native}
              </button>
            ))}
          </div>
        </div>

        {hasBoth && (
          <div>
            <label htmlFor={`share-mode-${property.id}`}>Include listing</label>
            <select
              id={`share-mode-${property.id}`}
              value={listingMode}
              onChange={e => {
                setListingMode(e.target.value as ShareListingMode);
                setEdited(false);
              }}
            >
              <option value="ALL">Rent &amp; Sale</option>
              <option value="RENT">Rent only</option>
              <option value="SALE">Sale only</option>
            </select>
          </div>
        )}
      </div>

      <label style={{ margin: 0, fontWeight: 500 }}>
        <input
          type="checkbox"
          checked={hideFlatNumber}
          onChange={e => {
            setHideFlatNumber(e.target.checked);
            setEdited(false);
          }}
          style={{ width: "auto", minHeight: 0 }}
        />{" "}
        Hide exact flat number (share society, building/wing &amp; floor only)
      </label>

      <div>
        <div className="row between" style={{ marginBottom: ".25rem" }}>
          <label htmlFor={`wa-msg-${property.id}`} style={{ margin: 0 }}>
            Message preview
          </label>
          {edited && (
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                setEdited(false);
                setCustomMessage(generated);
              }}
            >
              Reset message
            </button>
          )}
        </div>
        <textarea
          id={`wa-msg-${property.id}`}
          rows={compact ? 9 : 12}
          value={message}
          onChange={e => {
            setCustomMessage(e.target.value);
            setEdited(true);
          }}
          style={{ minHeight: compact ? "180px" : "240px", fontFamily: "inherit" }}
        />
      </div>

      {error && (
        <div className="notice err" style={{ marginBottom: 0 }} role="alert">
          {error}
        </div>
      )}
      {statusNote && (
        <div className="notice good" style={{ marginBottom: 0 }} role="status">
          {statusNote}
        </div>
      )}

      <div className="row">
        <button type="button" className="btn primary" onClick={handleSendWhatsApp}>
          Send on WhatsApp
        </button>
        <button type="button" className="btn" onClick={handleCopy}>
          {copied ? "Copied!" : "Copy message"}
        </button>
      </div>
    </div>
  );
}

export function SharePropertyButton({ property, brokerName }: { property: PropertyRow; brokerName: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button type="button" className="btn sm wa" onClick={() => setOpen(true)}>
        Share to customer
      </button>
      {open && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Share ${property.societyName} Flat ${property.flatNumber} on WhatsApp`}
          onClick={e => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="modal-card card stack">
            <div className="row between">
              <div>
                <h2 style={{ margin: 0 }}>Share on WhatsApp</h2>
                <small className="muted">
                  {property.societyName} · Flat {property.flatNumber} ({property.bhk})
                </small>
              </div>
              <button type="button" className="btn sm" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
            <SharePropertyWhatsApp property={property} brokerName={brokerName} compact />
          </div>
        </div>
      )}
    </>
  );
}
