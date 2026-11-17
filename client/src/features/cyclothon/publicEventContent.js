// Publication is controlled by the public API, not by an image-host allowlist.
export function isPublishedEventPhoto(item) {
  if (!item?.image_url || item.featured === false) return false;
  try {
    const url = new URL(item.image_url, "https://event.invalid");
    return ["https:", "http:"].includes(url.protocol);
  } catch { return false; }
}
