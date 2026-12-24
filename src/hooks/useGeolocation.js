import { useState, useEffect, useCallback, useRef } from "react";

const supported = () =>
  typeof navigator !== "undefined" && !!navigator.geolocation;

const PRECISE = { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 };
const COARSE = { enableHighAccuracy: false, timeout: 20000, maximumAge: 300000 };
const TIMEOUT = 3; // GeolocationPositionError.TIMEOUT

/**
 * Custom hook that asks the browser for the user's GPS coordinates.
 *
 * Returns:
 *   position   – { latitude, longitude } once resolved, else null
 *   error      – error message string if denied / unavailable
 *   loading    – true while resolving
 *   attempt    – counts settled requests, so callers can refetch after a
 *                refresh that lands on the same coordinates
 *   refresh    – () → re-request the user's location
 */
export default function useGeolocation() {
  const [state, setState] = useState(() => ({
    position: null,
    error: supported() ? null : "Geolocation is not supported by your browser.",
    loading: supported(),
    attempt: 0,
  }));
  const softTimeout = useRef(null);

  const request = useCallback(() => {
    if (!supported()) return;
    clearTimeout(softTimeout.current);

    const fail = (error) => {
      clearTimeout(softTimeout.current);
      setState((s) => ({ ...s, error, loading: false, attempt: s.attempt + 1 }));
    };
    // A fix is always welcome, even after we fell back to the default city:
    // people often take more than 5s to answer the permission prompt.
    const succeed = (pos) => {
      clearTimeout(softTimeout.current);
      setState((s) => ({
        position: {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        },
        error: null,
        loading: false,
        attempt: s.attempt + 1,
      }));
    };

    // Soft timeout: some browsers (and headless previews) never fire either
    // callback if the user doesn't interact with the permission prompt.
    // Fall back after 5s so the app doesn't hang on a blank screen.
    softTimeout.current = setTimeout(
      () => fail("Location request timed out — using a default city."),
      5000
    );

    navigator.geolocation.getCurrentPosition(
      succeed,
      (err) => {
        fail(err.message);
        // Allowed, but no precise fix in time (indoors, cold GPS). Show the
        // fallback now and keep trying for a coarse one.
        if (err.code === TIMEOUT) {
          navigator.geolocation.getCurrentPosition(succeed, () => {}, COARSE);
        }
      },
      PRECISE
    );
  }, []);

  const refresh = useCallback(() => {
    if (!supported()) return;
    setState((s) => ({ ...s, error: null, loading: true }));
    request();
  }, [request]);

  // Kick off on mount
  useEffect(() => {
    request();
    return () => clearTimeout(softTimeout.current);
  }, [request]);

  return { ...state, refresh };
}
