import { getStorage } from "@/lib/storage";
import type { MediaRow } from "@/db/media";
import { setCoverAction, deleteMediaAction } from "@/app/actions";
import { prettySize } from "@/lib/media";
import ConfirmButton from "./ConfirmButton";
export default async function MediaGallery({ propertyId, items, canEdit }: { propertyId: string; items: MediaRow[]; canEdit: boolean }) {
  const st = getStorage(); if (!items.length) return null;
  if (!st) return <p className="muted">Photos exist but file storage isn’t configured on this server.</p>;
  const urls = await Promise.all(items.map(m => st.signedUrl(m.storage_key, m.content_type))), photos = items.map((m, i) => ({ m, url: urls[i] })).filter(x => x.m.kind === "IMAGE"), videos = items.map((m, i) => ({ m, url: urls[i] })).filter(x => x.m.kind === "VIDEO");
  const tools = (m: MediaRow, noun: string) => canEdit && <div className="row" style={{ marginTop: ".3rem" }}>
    {m.kind === "IMAGE" && !m.is_cover && <form action={setCoverAction}><input type="hidden" name="propertyId" value={propertyId} /><input type="hidden" name="mediaId" value={m.id} /><input type="hidden" name="makeCover" value="1" /><button className="btn sm" type="submit">Make cover</button></form>}
    <form action={deleteMediaAction}><input type="hidden" name="propertyId" value={propertyId} /><input type="hidden" name="mediaId" value={m.id} /><input type="hidden" name="confirmDelete" value="1" /><ConfirmButton className="btn sm" message={`Delete this ${noun}? This can’t be undone.`}>Delete</ConfirmButton></form></div>;
  return <div className="stack">
    {photos.length > 0 && <div className="gallery">{photos.map(({ m, url }) => <figure key={m.id} style={{ margin: 0 }}><a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="Photo of the flat" loading="lazy" /></a>{m.is_cover && <span className="badge green">Cover photo</span>}{tools(m, "photo")}</figure>)}</div>}
    {videos.map(({ m, url }) => <div key={m.id}><video className="media-video" controls playsInline preload="metadata" src={url} /><small className="muted">Video · {prettySize(m.size)}</small>{tools(m, "video")}</div>)}</div>;
}
