const MAX = 2048; // mniejsze pliki: przy kilkudziesięciu zdjęciach wysyłka trwa dużo krócej (podgląd i tak 1600 px)

/** Zdjęcie z telefonu: dłuższy bok najwyżej 2048 px, JPEG 0.85, obrót wg EXIF. Inne pliki bez zmian. */
export async function resizePhoto(file: Blob): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return file; // przeglądarka nie zna formatu; serwer oceni
  }
  try {
    const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    // małe JPEG/PNG/WebP bez zmian; inne formaty (np. HEIC) i tak na JPEG
    if (k === 1 && /^image\/(jpeg|png|webp)$/.test(file.type)) return file;
    if (typeof OffscreenCanvas === 'undefined') return file; // starsze iPhone'y (przed iOS 16.4): oryginał, serwer przyjmie
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    return await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  } finally {
    bmp.close();
  }
}

/** Zdjęcie profilowe: środek kadru do kwadratu `px`, JPEG 0.85 (serwer i tak robi 256 px WebP). Nieznany format idzie bez zmian. */
export async function squarePhoto(file: Blob, px = 512): Promise<Blob> {
  if (typeof OffscreenCanvas === 'undefined') return file; // serwer i tak przycina do 256 px
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return file;
  }
  try {
    const side = Math.min(bmp.width, bmp.height), out = Math.min(px, side);
    const c = new OffscreenCanvas(out, out);
    c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
    return await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  } finally {
    bmp.close();
  }
}
