import type { Metadata, Viewport } from "next";
import { Geist, Press_Start_2P } from "next/font/google";
import "./globals.css";
import { FloatingFeedback } from "@/components/FeedbackButton";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// The retro face used for names, HP boxes, and buttons. Body copy stays in a
// normal sans so the battle log is readable at speed.
const pixel = Press_Start_2P({
  variable: "--font-pixel",
  weight: "400",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Choose Your Fighter",
  description: "Draft a team of AI-judged fighters and battle it out",
};

// Stated explicitly rather than relying on the framework default: the arena is
// laid out for the device width and must never need a pinch to fit.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${pixel.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-zinc-950 text-zinc-100">
        {children}
        <FloatingFeedback />
      </body>
    </html>
  );
}
