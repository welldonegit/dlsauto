/**
 * A plain note in the edit form — a `ui` field (not stored) whose text comes
 * from the field config's `clientProps`. For «the site takes this from
 * elsewhere» hints (audit 18.12, owner 19.12).
 */
export function AdminNote({ text }: { text: string }) {
  return (
    <div className="field-type" style={{ marginBottom: 'var(--base)' }}>
      <div className="field-description">{text}</div>
    </div>
  )
}
