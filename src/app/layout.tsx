import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AWS SAA-C03 Exam Simulator (Independent Practice)",
  description:
    "Local-first independent practice simulator for AWS Certified Solutions Architect – Associate (SAA-C03).",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
