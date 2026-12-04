"use client";

import { useState } from "react";

type U = { email: string; name: string; role: string; isActive: boolean; trackAdminDetails?: boolean };
const ROLES = [
  { id: "user", label: "User", hint: "Sees only their own activity" },
  { id: "lead", label: "Lead", hint: "Sees all TAs' reports & analytics" },
  { id: "admin", label: "Admin", hint: "Full access + manage people & roles" },
];

export function Users({ users, self }: { users: U[]; self: string }) {
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");

  async function remove(u: U) {
    if (!confirm(`Permanently remove ${u.name} (${u.email})? Their connected browsers and tracked activity are deleted too. This cannot be undone.`)) return;
    setError("");
    const res = await fetch("/api/users", { method: "DELETE", body: JSON.stringify({ email: u.email }) });
    if (res.ok) location.reload(); else setError((await res.json()).error ?? "Could not remove.");
  }

  async function save(u: U) {
    setError("");
    const res = await fetch("/api/users", { method: "POST", body: JSON.stringify(u) });
    if (res.ok) location.reload(); else setError((await res.json()).error ?? "Could not save.");
  }

  const filtered = users.filter(u => {
    if (roleFilter && u.role !== roleFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <>
      <div className="overview-head">
        <div>
          <h1>People &amp; Roles</h1>
          <p className="soft">Assign team members and manage their access roles.</p>
        </div>
        <div className="pill-group" role="group" aria-label="Filter by role">
          <button type="button" className="pill" aria-pressed={roleFilter === ""} onClick={() => setRoleFilter("")}>All ({users.length})</button>
          {ROLES.map(r => (
            <button key={r.id} type="button" className="pill" aria-pressed={roleFilter === r.id} onClick={() => setRoleFilter(r.id)}>
              {r.label} ({users.filter(u => u.role === r.id).length})
            </button>
          ))}
        </div>
      </div>

      <div className="cards">
        {ROLES.map(r => (
          <div className="card" key={r.id}>
            <span className="role-badge" data-role={r.id}>{r.label}</span>
            <p className="soft" style={{ margin: "8px 0 0", fontSize: 13 }}>{r.hint}</p>
          </div>
        ))}
      </div>

      {error && <p role="alert" className="alert">{error}</p>}

      <div className="row" style={{ marginTop: 0 }}>
        <label className="field" style={{ flex: "1 1 260px" }}>
          Search people
          <input type="search" placeholder="Filter by name or @career141.com email…" value={search} onChange={e => setSearch(e.target.value)} />
        </label>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th />
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map(u => (
              <Row key={u.email} user={u} onSave={save} onRemove={u.email === self ? undefined : remove} />
            ))}
            {!filtered.length && (
              <tr><td colSpan={6} className="empty">No matching people found.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <section className="panel" style={{ marginTop: 20 }}>
        <div className="panel-head">
          <h2>Assign a person</h2>
          <p>Add a Career141 team member and assign their role.</p>
        </div>
        <Add onSave={save} />
      </section>
    </>
  );
}

function Row({ user, onSave, onRemove }: { user: U; onSave: (u: U) => void; onRemove?: (u: U) => void }) {
  const [role, setRole] = useState(user.role);
  const [isActive, setActive] = useState(user.isActive);
  const trackOn = Boolean(user.trackAdminDetails);
  const dirty = role !== user.role || isActive !== user.isActive;
  return (
    <tr>
      <td>
        <div className="user-name-cell">
          {user.role === "admin" && (
            <button
              type="button"
              className="track-toggle"
              aria-pressed={trackOn}
              title={trackOn ? "Tracking details visible — click to hide" : "Tracking details hidden — click to show"}
              onClick={() => onSave({ ...user, role, isActive, trackAdminDetails: !trackOn })}
            >
              <span className="track-toggle-dot" aria-hidden="true" />
              {trackOn ? "Tracking" : "Track"}
            </button>
          )}
          <strong>{user.name}</strong>
        </div>
      </td>
      <td className="soft">{user.email}</td>
      <td>
        <select aria-label={`Role for ${user.name}`} value={role} onChange={e => setRole(e.target.value)}>
          {ROLES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
      </td>
      <td>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input type="checkbox" checked={isActive} onChange={e => setActive(e.target.checked)} />
          <span className="soft">{isActive ? "Active" : "Inactive"}</span>
        </label>
      </td>
      <td>
        <button type="button" className={dirty ? "primary" : ""} disabled={!dirty} onClick={() => onSave({ ...user, role, isActive })}>
          Save
        </button>
      </td>
      <td>{onRemove && <button type="button" className="link" onClick={() => onRemove(user)}>Remove</button>}</td>
    </tr>
  );
}

function Add({ onSave }: { onSave: (u: U) => void }) {
  return (
    <form
      className="row"
      style={{ margin: 0 }}
      onSubmit={e => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        onSave({ name: String(f.get("name")), email: String(f.get("email")), role: String(f.get("role")), isActive: true });
      }}
    >
      <label className="field">Name<input name="name" required placeholder="Full name" /></label>
      <label className="field">Email<input name="email" type="email" required placeholder="name@career141.com" /></label>
      <label className="field">
        Role
        <select name="role" defaultValue="user">
          {ROLES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
      </label>
      <button type="submit" className="primary">Assign person</button>
    </form>
  );
}
