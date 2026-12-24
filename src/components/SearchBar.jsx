import { useState, useRef, useEffect } from "react";
import { geocodeSearch } from "../services/geocoder";
import { trackEvent } from "../utils/analytics";

/**
 * SearchBar — let users plan ahead. Type any address, landmark, or
 * city; we geocode via OSM Nominatim; on select, the app re-centers
 * to that point and re-fetches bathrooms.
 *
 * Use cases:
 *   - "I'm flying to Tokyo tomorrow, what bathrooms are around the
 *     Shibuya station?"
 *   - "Where are the bathrooms near Disneyland?"
 *   - "I'm planning a road trip — bathrooms along the route"
 *
 * Props:
 *   onPick({ lat, lng, displayName }) — fires when user selects a result
 *   onClear()                        — fires when user clicks ✕ to reset
 */
export default function SearchBar({ onPick, onClear }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef(null);
  const containerRef = useRef(null);

  const requestRef = useRef(0); // only the latest search may update the list

  // Drop any pending or in-flight search
  const cancelSearch = () => {
    clearTimeout(debounceRef.current);
    requestRef.current += 1;
    setLoading(false);
  };
  useEffect(() => () => clearTimeout(debounceRef.current), []);

  // Search from typing only (not from an effect on `query`), so filling the box
  // with the picked result doesn't search again and re-open the list.
  const onType = (text) => {
    setQuery(text);
    cancelSearch();
    if (text.trim().length < 3) {
      setResults([]);
      setOpen(false);
      return;
    }
    const request = requestRef.current;
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      const found = await geocodeSearch(text);
      if (request !== requestRef.current) return;
      setResults(found);
      setLoading(false);
      setOpen(true);
    }, 350);
  };

  // Click outside → close
  useEffect(() => {
    const onClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onClick);
    return () => document.removeEventListener("pointerdown", onClick);
  }, []);

  const select = (r) => {
    cancelSearch();
    setQuery(r.displayName.split(",").slice(0, 2).join(","));
    setOpen(false);
    // Never send the text itself: it is often a home or work address
    trackEvent("place_searched", { resultType: r.type });
    onPick({ lat: r.lat, lng: r.lng, displayName: r.displayName });
  };

  const clear = () => {
    cancelSearch();
    setQuery("");
    setResults([]);
    setOpen(false);
    onClear?.();
  };

  return (
    <div className="searchbar" ref={containerRef}>
      <div className="searchbar-input-wrap">
        <span className="searchbar-icon" aria-hidden="true">🔎</span>
        <input
          className="searchbar-input"
          placeholder="Search anywhere — address, landmark, city…"
          value={query}
          onChange={(e) => onType(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
          onFocus={() => results.length > 0 && setOpen(true)}
          autoComplete="off"
          aria-label="Search any place"
        />
        {query && (
          <button className="searchbar-clear" onClick={clear} aria-label="Clear">×</button>
        )}
      </div>

      {open && (
        <ul className="searchbar-results" aria-label="Search results">
          {loading && <li className="searchbar-loading">Searching…</li>}
          {!loading && results.length === 0 && query.length >= 3 && (
            <li className="searchbar-empty">No matches.</li>
          )}
          {!loading && results.map((r, i) => (
            <li key={i}>
              <button
                className="searchbar-result"
                onClick={() => select(r)}
              >
                <span className="searchbar-result-name">{r.displayName.split(",")[0]}</span>
                <span className="searchbar-result-rest">
                  {r.displayName.split(",").slice(1).join(",")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
