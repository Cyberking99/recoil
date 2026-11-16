import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

// Brand typography (see brand.md): Plus Jakarta Sans for UI, JetBrains Mono for numbers/hashes.
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Recoil — cross-chain intents settled by Reactive",
  description: "Live settlement timeline for Recoil intents across Sepolia, Base Sepolia and Reactive Lasna.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // Dark is the primary theme for this dashboard; light tokens exist for a future toggle.
    <html lang="en" className={`dark ${jakarta.variable} ${jetbrainsMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
