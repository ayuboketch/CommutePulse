export type LatLng = { lat: number; lng: number };

export type GoogleMapInstance = {
  setCenter: (center: LatLng) => void;
  setZoom: (zoom: number) => void;
};

export type GooglePolylineInstance = { setMap: (map: GoogleMapInstance | null) => void };

export type GoogleMapsLibrary = {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMapInstance;
  Polyline: new (options: Record<string, unknown>) => GooglePolylineInstance;
  TrafficLayer: new () => { setMap: (map: GoogleMapInstance | null) => void };
};

export type PlacePrediction = {
  placeId: string;
  text: { text: string };
  mainText?: { text: string };
  secondaryText?: { text: string };
};

export type GooglePlacesLibrary = {
  AutocompleteSessionToken: new () => object;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (request: {
      input: string;
      includedRegionCodes: string[];
      locationBias: { north: number; south: number; east: number; west: number };
      sessionToken: object;
    }) => Promise<{ suggestions: Array<{ placePrediction?: PlacePrediction }> }>;
  };
};

type GoogleMapsNamespace = {
  importLibrary: (name: "maps" | "places") => Promise<unknown>;
};

declare global {
  interface Window {
    google?: { maps?: GoogleMapsNamespace };
    __commutePulseGoogleMapsReady?: () => void;
  }
}

let mapsScriptPromise: Promise<void> | null = null;

function loadMapsScript(apiKey: string): Promise<void> {
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  if (mapsScriptPromise) return mapsScriptPromise;

  mapsScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-commutepulse-maps]");
    const script = existing ?? document.createElement("script");
    const timeout = window.setTimeout(() => {
      delete window.__commutePulseGoogleMapsReady;
      mapsScriptPromise = null;
      reject(new Error("Google Maps timed out. Check Maps JavaScript API, billing, browser-key referrers, and network access."));
    }, 20_000);

    const finish = () => {
      window.clearTimeout(timeout);
      delete window.__commutePulseGoogleMapsReady;
      if (window.google?.maps?.importLibrary) resolve();
      else {
        mapsScriptPromise = null;
        reject(new Error("Google Maps loaded without its library interface. Check the Maps JavaScript API and browser key restrictions."));
      }
    };

    window.__commutePulseGoogleMapsReady = finish;
    script.addEventListener("error", () => {
      window.clearTimeout(timeout);
      delete window.__commutePulseGoogleMapsReady;
      mapsScriptPromise = null;
      reject(new Error("Google Maps could not load. Check the browser key, Maps JavaScript API, billing, and allowed referrers."));
    }, { once: true });

    if (!existing) {
      script.dataset.commutepulseMaps = "true";
      script.async = true;
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&loading=async&callback=__commutePulseGoogleMapsReady`;
      document.head.append(script);
    } else if (existing.dataset.loaded === "true") {
      window.clearTimeout(timeout);
      delete window.__commutePulseGoogleMapsReady;
      mapsScriptPromise = null;
      reject(new Error("The existing Google Maps script did not initialize. Reload the page and check the browser key restrictions."));
    } else {
      existing.addEventListener("load", finish, { once: true });
    }
  });

  return mapsScriptPromise;
}

export async function loadGoogleMapsLibrary(apiKey: string): Promise<GoogleMapsLibrary> {
  await loadMapsScript(apiKey);
  const library = await window.google!.maps!.importLibrary("maps") as GoogleMapsLibrary;
  const missing = ["Map", "TrafficLayer", "Polyline"].filter((name) => !(library as unknown as Record<string, unknown>)[name]);
  if (missing.length) {
    throw new Error(`Google Maps did not provide ${missing.join(", ")}. Check Maps JavaScript API, billing, and browser-key restrictions.`);
  }
  return library;
}

export async function loadGooglePlacesLibrary(apiKey: string): Promise<GooglePlacesLibrary> {
  await loadMapsScript(apiKey);
  const library = await window.google!.maps!.importLibrary("places") as GooglePlacesLibrary;
  if (!library.AutocompleteSuggestion || !library.AutocompleteSessionToken) {
    throw new Error("Google Places autocomplete is unavailable. Enable Places API (New) for this key.");
  }
  return library;
}
