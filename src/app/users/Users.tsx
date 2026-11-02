"use client";
import { useState } from "react";

type U = { email: string; name: string; role: string; isActive: boolean };
const ROLES = ["user", "lead", "admin"];

export function Users({ users }: { users: U[] }) {
  const [error, setError] = useState("");
  async function save(u: U) {
    setError("");
    const res = await fetch("/api/users", { method: "POST", body: JSON.stringify(u) });
    if (res.ok) location.reload(); else setError((await res.json()).error ?? "Could not save.");
  }
  return <>
    <h1>Users</h1>
    <p className="soft">Admins and leads see everyone's activity. Users see only their own.</p>
    {error && <p role="alert" className="alert">{error}</p>}
    <div className="table-wrap"><table>
      <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Active</th><th /></tr></thead>
      <tbody>{users.map(u => <Row key={u.email} user={u} onSave={save} />)}</tbody>
    </table></div>
    <h2>Add a user</h2>
    <Add onSave={save} />
  </>;
}

function Row({ user, onSave }: { user: U; onSave: (u: U) => void }) {
  const [role, setRole] = useState(user.role);
  const [isActive, setActive] = useState(user.isActive);
  return <tr><td>{user.name}</td><td>{user.email}</td>
    <td><select value={role} onChange={e => setRole(e.target.value)}>{ROLES.map(r => <option key={r}>{r}</option>)}</select></td>
    <td><input type="checkbox" checked={isActive} onChange={e => setActive(e.target.checked)} /></td>
    <td><button disabled={role === user.role && isActive === user.isActive} onClick={() => onSave({ ...user, role, isActive })}>Save</button></td></tr>;
}

function Add({ onSave }: { onSave: (u: U) => void }) {
  return <form className="row" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onSave({ name: String(f.get("name")), email: String(f.get("email")), role: String(f.get("role")), isActive: true }); }}>
    <label className="field">Name<input name="name" required /></label>
    <label className="field">Email<input name="email" type="email" required placeholder="name@career141.com" /></label>
    <label className="field">Role<select name="role">{ROLES.map(r => <option key={r}>{r}</option>)}</select></label>
    <button className="primary">Add</button>
  </form>;
}
