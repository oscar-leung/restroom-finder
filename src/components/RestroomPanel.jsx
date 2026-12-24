import { useState, useEffect, useRef } from "react";
import { formatDistance } from "../utils/distance";
import { formatLastVisit } from "../services/visitTracker";
import { isOpenNow, formatHours } from "../utils/hours";
import { isFavorite, toggleFavorite } from "../services/favorites";
import { tryUnlock } from "../services/achievements";
import { reportClean, getCleaningLog, formatRelative, getBountyStatus } from "../services/cleaningLog";
import { uploadPhoto, getPhotos } from "../services/photos";
import { reportCondition, getBathroomState, REPORT_TYPES } from "../services/conditionReports";
import { trackEvent } from "../utils/analytics";
import useDialog from "../hooks/useDialog";
import Reviews from "./Reviews";

/**
 * RestroomPanel — full details modal for a selected restroom.
 * Slides up from the bottom on mobile, centered card on desktop.
 *
 * Props:
 *   restroom  – restroom object. Mount with key={restroom.id}: per-restroom
 *               state is read once, on mount.
 *   onClose   – close callback
 */
export default function RestroomPanel({ restroom, visitRecord, onClose, onAchievement }) {
  const dialogRef = useDialog(onClose);
  const [favorited, setFavorited] = useState(() => isFavorite(restroom.id));
  const [cleaning, setCleaning] = useState(() => getCleaningLog(restroom.id));
  const [photos, setPhotos] = useState([]);
  const [uploadError, setUploadError] = useState(null);
  const [bathState, setBathState] = useState(() => getBathroomState(restroom.id));
  const [reportToast, setReportToast] = useState(null);
  const fileRef = useRef(null);

  // photos are async (IndexedDB, which can be blocked in private windows)
  useEffect(() => {
    let cancelled = false;
    getPhotos(restroom.id)
      .then((p) => { if (!cancelled) setPhotos(p); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [restroom.id]);

  const onReport = (type) => {
    const result = reportCondition(restroom.id, type);
    if (!result) return;
    if (result.rateLimited) {
      setReportToast("Already reported recently — try again in 30 min.");
      setTimeout(() => setReportToast(null), 3000);
      return;
    }
    setBathState(getBathroomState(restroom.id));
    setReportToast(`+${result.awarded} pts · thanks for reporting`);
    setTimeout(() => setReportToast(null), 3000);
    trackEvent("condition_reported", { id: String(restroom.id), type, points: result.awarded });
  };

  const onClean = () => {
    const updated = reportClean(restroom.id);
    setCleaning(updated);
    trackEvent("clean_reported", { id: String(restroom.id) });
  };

  const onPickFile = () => fileRef.current?.click();
  const onFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadError(null);
    try {
      await uploadPhoto(restroom.id, file);
      const fresh = await getPhotos(restroom.id);
      setPhotos(fresh);
      trackEvent("photo_uploaded", { id: String(restroom.id) });
    } catch (err) {
      setUploadError(err.message || "Couldn't upload that photo.");
    }
  };

  const bounty = getBountyStatus(restroom.id);

  const onToggleFav = () => {
    const isNow = toggleFavorite(restroom.id);
    setFavorited(isNow);
    trackEvent("favorite_toggled", { id: String(restroom.id), on: isNow });
    if (isNow) {
      const ach = tryUnlock("first_favorite");
      if (ach && onAchievement) onAchievement(ach);
    }
  };

  // Street View deep-link — works without an API key, opens
  // Google Maps' panorama view of the location.
  const streetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${restroom.latitude},${restroom.longitude}`;

  const address = [restroom.street, restroom.city, restroom.state]
    .filter(Boolean)
    .join(", ");
  const score = (restroom.upvote || 0) - (restroom.downvote || 0);

  // Universal map link: on iOS opens Apple Maps, on Android opens Google Maps,
  // everywhere else opens maps.google.com. The `geo:` scheme is understood by
  // Android; iOS falls back to Google Maps URL.
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${restroom.latitude},${restroom.longitude}`;

  return (
    <>
      {/* Dark backdrop — tap to close */}
      <div className="modal-backdrop" onClick={onClose} />

      <div ref={dialogRef} tabIndex={-1} className="modal" role="dialog" aria-modal="true" aria-labelledby="panel-title">
        {/* Grip handle for drag feel */}
        <div className="modal-grip" />

        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>

        <button
          className={`modal-fav ${favorited ? "modal-fav-on" : ""}`}
          onClick={onToggleFav}
          aria-pressed={favorited}
          aria-label={favorited ? "Remove from favorites" : "Add to favorites"}
          title={favorited ? "Pinned to your speed dial" : "Pin to your speed dial"}
        >
          {favorited ? "★" : "☆"}
        </button>

        <h2 id="panel-title" className="modal-title">{restroom.name || "Unnamed Restroom"}</h2>

        <div className="modal-meta">
          {restroom.distance != null && (
            <span className="meta-item">
              <span aria-hidden="true">📍</span> {formatDistance(restroom.distance)} away
            </span>
          )}
          {score !== 0 && (
            <span className="meta-item">
              {score > 0 ? "👍" : "👎"} {Math.abs(score)}
            </span>
          )}
          {visitRecord && visitRecord.count > 0 && (
            <span className="meta-item meta-visited">
              <span aria-hidden="true">👟</span> {visitRecord.count}× by you
              {visitRecord.lastVisited && ` · last ${formatLastVisit(visitRecord.lastVisited)}`}
            </span>
          )}
        </div>

        {address && <p className="modal-address">{address}</p>}

        <div className="modal-badges">
          {restroom.accessible && (
            <span className="badge badge-accessible">♿ Accessible</span>
          )}
          {restroom.unisex && (
            <span className="badge badge-unisex">⚧ Gender Neutral</span>
          )}
          {restroom.fee === false && (
            <span className="badge badge-free">Free</span>
          )}
          {restroom.fee === true && (
            <span className="badge badge-paid">Paid</span>
          )}
          {restroom.single_occupant === true && (
            <span className="badge badge-private">🔒 Private (single-occupant)</span>
          )}
          {restroom.family === true && (
            <span className="badge badge-family">👨‍👩‍👧 Family-friendly</span>
          )}
          {(() => {
            const { isOpen, knownStatus } = isOpenNow(restroom.opening_hours);
            if (!knownStatus) return null;
            return isOpen
              ? <span className="badge badge-open">🟢 Open now</span>
              : <span className="badge badge-closed">🔴 Closed now</span>;
          })()}
          {!restroom.accessible && !restroom.unisex && restroom.fee == null && !restroom.opening_hours && (
            <span className="badge badge-none">No info</span>
          )}
        </div>

        {restroom.opening_hours && (
          <section className="modal-section">
            <h3>Hours</h3>
            <p>{formatHours(restroom.opening_hours)}</p>
          </section>
        )}

        {restroom.directions && (
          <section className="modal-section">
            <h3>Directions</h3>
            <p>{restroom.directions}</p>
          </section>
        )}

        {restroom.comment && (
          <section className="modal-section">
            <h3>Notes</h3>
            <p>{restroom.comment}</p>
          </section>
        )}

        {/* Photos section */}
        <section className="modal-section">
          <h3>Photos</h3>
          {photos.length > 0 ? (
            <div className="photo-grid">
              {photos.map((p) => (
                <a
                  key={p.id}
                  href={p.dataUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="photo-thumb"
                >
                  <img src={p.dataUrl} alt={`Photo added ${new Date(p.uploadedAt).toLocaleDateString()}`} loading="lazy" />
                </a>
              ))}
            </div>
          ) : (
            <p className="muted">No photos yet — be the first.</p>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={onFileChange}
            hidden
          />
          <button className="btn-secondary" onClick={onPickFile}>
            📷 Upload a photo
          </button>
          {uploadError && <p className="upload-error">{uploadError}</p>}
        </section>

        {/* Condition report — GasBuddy-style one-tap status reporting */}
        <section className="modal-section">
          <h3>Report condition (earn points)</h3>
          <div className="condition-grid">
            {Object.entries(REPORT_TYPES).map(([type, meta]) => (
              <button
                key={type}
                className="condition-btn"
                onClick={() => onReport(type)}
                title={`+${meta.points} pts`}
              >
                <span className="condition-icon" aria-hidden="true">{meta.icon}</span>
                <span className="condition-label">{meta.label}</span>
                <span className="condition-pts">+{meta.points}</span>
              </button>
            ))}
          </div>
          {bathState && bathState.length > 0 && (
            <div className="condition-current">
              <span className="muted">Latest reports:</span>
              {bathState.map((r) => (
                <span key={r.type} className="condition-pill">
                  {REPORT_TYPES[r.type].icon} {REPORT_TYPES[r.type].label}
                  <span className="condition-when">{formatRelative(r.ts)}</span>
                </span>
              ))}
            </div>
          )}
          {reportToast && <div className="condition-toast" role="status">{reportToast}</div>}
        </section>

        {/* Cleaning log + bounty */}
        <section className="modal-section">
          <h3>Cleanliness</h3>
          {cleaning ? (
            <p className="muted">
              Last reported clean <strong>{formatRelative(cleaning.lastCleanedAt)}</strong>
              {cleaning.count > 1 && ` · ${cleaning.count} reports total`}
            </p>
          ) : (
            <p className="muted">No cleanliness reports yet.</p>
          )}
          {bounty.eligible && (
            <div className="bounty-banner" title="Future feature — not yet payable">
              💵 <strong>${bounty.value.toFixed(2)}</strong> bounty available · {bounty.reason}
              <span className="bounty-soon">coming soon</span>
            </div>
          )}
          <button className="btn-secondary" onClick={onClean}>
            🧼 Report it's clean now
          </button>
        </section>

        <a
          className="cta-button"
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackEvent("directions_opened", { id: String(restroom.id) })}
        >
          Get Directions →
        </a>

        <a
          className="secondary-link"
          href={streetViewUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackEvent("street_view_opened", { id: String(restroom.id) })}
        >
          🛣️ See on Street View
        </a>

        <Reviews restroomId={restroom.id} />
      </div>
    </>
  );
}
