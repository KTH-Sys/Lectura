import type { Metadata } from "next";
import { Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";
import { LogoMark } from "@/components/Logo";
import { Nav } from "@/components/Nav";
import "./globals.css";

const display = Inter_Tight({ variable: "--font-display", subsets: ["latin"], weight: ["400", "500", "600"] });
const body = Inter({ variable: "--font-body", subsets: ["latin"] });
const code = JetBrains_Mono({ variable: "--font-code", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Lectura: notes in, explainer video out",
  description: "Turn a prompt or your lecture notes into a narrated, animated explainer video, written as Manim code and timed to the word.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${code.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Nav />
        <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 pb-24 pt-28 sm:px-6">{children}</main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-faint sm:px-6">
            <span className="flex items-center gap-2 text-muted">
              <LogoMark className="h-4 w-4" />
              Lectura
            </span>
            <span className="tc">OpenAI Responses API · Manim Community · ffmpeg</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
