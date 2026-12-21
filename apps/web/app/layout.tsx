import "./style.css";
import type { ReactNode } from "react";
export const metadata = {
  title: "Meet Right Love | Toronto",
  referrer: "same-origin",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-CA">
      <body>{children}</body>
    </html>
  );
}
