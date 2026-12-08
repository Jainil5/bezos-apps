import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bezos Business Suite",
  description:
    "Local-first business suite: Invoicer, CRM and Reviews AI on one login and one shared database.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
