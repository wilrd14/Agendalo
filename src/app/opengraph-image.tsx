import { ImageResponse } from "next/og";

export const alt = "Agendalo — reservas y cobros en línea para tu negocio";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column",
          justifyContent: "space-between", background: "#ff3d7f", color: "#141414", padding: 72,
        }}
      >
        <div style={{ fontSize: 220, fontWeight: 900, letterSpacing: -8, lineHeight: 0.9, display: "flex" }}>
          AGENDALO
        </div>
        <div style={{ fontSize: 44, fontWeight: 700, maxWidth: 900, lineHeight: 1.15, display: "flex" }}>
          Tus clientes reservan y pagan solos desde tu enlace.
        </div>
        <div style={{ fontSize: 34, display: "flex" }}>agendalo.dev</div>
      </div>
    ),
    size,
  );
}
