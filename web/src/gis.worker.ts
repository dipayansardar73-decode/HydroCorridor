import { rebuild } from "./gis";
self.onmessage = (event) => {
  try {
    const { bundle, threshold, alignment, outlet } = event.data;
    self.postMessage({
      ok: true,
      bundle: rebuild(bundle, threshold, alignment || bundle.alignment, outlet),
    });
  } catch (e) {
    self.postMessage({ ok: false, error: String(e) });
  }
};
