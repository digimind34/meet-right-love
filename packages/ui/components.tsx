import type { ComponentProps, ReactNode } from "react";
export function Button(p: ComponentProps<"button">) {
  return <button {...p} />;
}
export function Input({
  label,
  ...p
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label>
      {label}
      <input required {...p} />
    </label>
  );
}
export function Card({ children }: { children: ReactNode }) {
  return <section className="card">{children}</section>;
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-label={name}>
      {name[0].toUpperCase()}
    </span>
  );
}
export function Modal(p: ComponentProps<"dialog">) {
  return <dialog {...p} />;
}
export function Toast({ children }: { children: ReactNode }) {
  return <p role="status">{children}</p>;
}
export function Skeleton() {
  return <div role="status" aria-label="Loading" className="skeleton" />;
}
