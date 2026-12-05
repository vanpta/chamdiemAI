import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// Google AI Studio tự cấp khóa qua biến môi trường GEMINI_API_KEY.
// Khi chạy ngoài AI Studio, khóa được đọc từ file .env (xem HUONG-DAN.md).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const apiKey = env.GEMINI_API_KEY ?? "";
  return {
    plugins: [react()],
    define: {
      "process.env.GEMINI_API_KEY": JSON.stringify(apiKey),
      "process.env.API_KEY": JSON.stringify(apiKey),
    },
  };
});
