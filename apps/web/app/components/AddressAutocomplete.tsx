"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { loadGooglePlacesLibrary, type PlacePrediction } from "./googleMaps";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSelect: (value: string) => void;
  onResolveChange: (resolved: boolean) => void;
};

export function AddressAutocomplete({ label, value, onChange, onSelect, onResolveChange }: Props) {
  const [suggestions, setSuggestions] = useState<PlacePrediction[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [editing, setEditing] = useState(false);
  const [focused, setFocused] = useState(false);
  const token = useRef<object | null>(null);
  const chosenValue = useRef("");
  const requestId = useRef(0);
  const listId = `${label.toLowerCase().replaceAll(" ", "-")}-suggestions`;
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

  useEffect(() => {
    if (!editing || !focused || value.trim().length < 2) {
      setSuggestions([]);
      setLoading(false);
      setMessage("");
      return;
    }
    if (value === chosenValue.current) {
      chosenValue.current = "";
      return;
    }
    if (!apiKey) {
      setMessage("Add a Google Maps browser key to enable place suggestions.");
      return;
    }

    const currentRequest = ++requestId.current;
    setMessage("");
    setLoading(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const places = await loadGooglePlacesLibrary(apiKey);
          token.current ??= new places.AutocompleteSessionToken();
          const result = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: value,
            includedRegionCodes: ["ke"],
            locationBias: { north: -1.12, south: -1.48, east: 37.08, west: 36.66 },
            sessionToken: token.current,
          });
          if (currentRequest !== requestId.current) return;
          setSuggestions(result.suggestions.flatMap((item) => item.placePrediction ? [item.placePrediction] : []));
          setMessage(result.suggestions.length ? "" : "No places found. Try a landmark or neighborhood.");
        } catch (error) {
          if (currentRequest !== requestId.current) return;
          setSuggestions([]);
          setMessage(error instanceof Error ? error.message : "Place suggestions are unavailable. You can still enter an address.");
        } finally {
          if (currentRequest === requestId.current) setLoading(false);
        }
      })();
    }, 250);

    return () => {
      window.clearTimeout(timer);
      requestId.current += 1;
    };
  }, [apiKey, editing, focused, value]);

  function choose(prediction: PlacePrediction) {
    const address = prediction.text.text;
    chosenValue.current = address;
    token.current = null;
    setSuggestions([]);
    setMessage("");
    setEditing(false);
    setActiveIndex(-1);
    onChange(address);
    onSelect(address);
    onResolveChange(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && suggestions.length) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp" && suggestions.length) {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      const selected = suggestions[activeIndex];
      if (selected) choose(selected);
    } else if (event.key === "Escape") {
      setSuggestions([]);
      setFocused(false);
    }
  }

  return <div className="address-field autocomplete-field">
    <small>{label}</small>
    <input
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
        onResolveChange(false);
        setEditing(true);
        setMessage("");
        setActiveIndex(-1);
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => { window.setTimeout(() => setFocused(false), 120); }}
      onKeyDown={handleKeyDown}
      aria-label={label === "FROM" ? "Route origin" : "Route destination"}
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={focused && suggestions.length > 0}
      aria-controls={listId}
      aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
      placeholder="Search a Nairobi place"
      autoComplete="off"
    />
    {focused && (loading || suggestions.length > 0 || message) && <div className="place-suggestions" id={listId} role="listbox" aria-label={`${label} place suggestions`}>
      {loading && <div className="suggestion-status" role="status">Searching places…</div>}
      {suggestions.map((prediction, index) => <button
        type="button"
        role="option"
        aria-selected={activeIndex === index}
        id={`${listId}-${index}`}
        className={`place-suggestion${activeIndex === index ? " active" : ""}`}
        key={prediction.placeId}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => choose(prediction)}
      >
        <strong>{prediction.mainText?.text ?? prediction.text.text}</strong>
        {prediction.secondaryText?.text && <span>{prediction.secondaryText.text}</span>}
      </button>)}
      {!loading && message && <div className="suggestion-status" role="status">{message}</div>}
    </div>}
  </div>;
}
