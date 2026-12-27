import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const sans = localFont({
  src: [{ path: "./fonts/Atkinson-Regular.ttf", weight: "400" }, { path: "./fonts/Atkinson-Bold.ttf", weight: "700" }],
  variable: "--font-sans", display: "swap",
});
const mono = localFont({ src: "./fonts/JetBrainsMono.ttf", weight: "100 800", variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Curtain — Accessibility testing studio",
  description: "An autonomous keyboard accessibility testing and repair studio.",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={sans.variable + " " + mono.variable}><body>{children}</body></html>;
}
