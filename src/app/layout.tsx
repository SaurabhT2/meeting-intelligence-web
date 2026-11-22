import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "Meeting Workspace",
  title: "Meeting Workspace — Meeting Intelligence",
  description: "Your private workspace for meeting recordings, transcripts and follow-through.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
