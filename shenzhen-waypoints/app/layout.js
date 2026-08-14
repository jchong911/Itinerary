import "./globals.css";

export const metadata = {
  title: "Shenzhen Waypoints",
  description:
    "A private map for bookmarking places to visit in Shenzhen, with photos, notes, and travel time from the border checkpoint.",
  icons: {
    icon:
      "data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>%F0%9F%93%8D</text></svg>",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
