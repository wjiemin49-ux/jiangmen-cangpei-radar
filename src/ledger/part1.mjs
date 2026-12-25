/**
 * Resolve one (source, id) after the coordinator checks the close policy.
 * Event text is compared exactly. at records arrival, not payload identity.
 * Inputs use the ingest Event schema; history contains accepted events only.
 */
export function resolveSameKey(history, event) {
  const versions = history.filter(
    candidate => candidate.source === event.source && candidate.id === event.id
  ).sort((a, b) => a.version - b.version);
  if (versions.length === 0) return null;

  const sameVersion = versions.filter(candidate => candidate.version === event.version);
  if (sameVersion.length > 0) {
    const sameText = sameVersion.every(candidate => candidate.text === event.text);
    return { action: sameText ? 'duplicate' : 'conflict', events: versions };
  }
  if (event.version < versions[versions.length - 1].version) {
    return { action: 'stale', events: versions };
  }
  return { action: 'update', events: [...versions, event] };
}
