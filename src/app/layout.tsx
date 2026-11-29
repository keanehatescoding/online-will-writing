import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Online Will Writing",
  description: "A guided flow for creating a Kenya-compliant will.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}