import type { Metadata } from "next";
import "./globals.css";
import WorkerStatusBanner from "./WorkerStatusBanner";
import WorkspaceFrame from "./WorkspaceFrame";

export const metadata: Metadata = {
  applicationName: "Meeting Workspace",
  title: "Meeting Workspace — Meeting Intelligence",
  description: "Your private workspace for meeting recordings, transcripts and follow-through.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <WorkerStatusBanner />
        <WorkspaceFrame>{children}</WorkspaceFrame>
      </body>
    </html>
  );
}
