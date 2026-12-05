import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { MotionConfig } from "motion/react";
import { Toaster } from "sonner";
import { AuthProvider } from "./features/auth/auth-context";
import { App } from "./app/app";
import "./styles.css";
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <MotionConfig reducedMotion="user">
        <BrowserRouter>
          <App />
        </BrowserRouter>
        <Toaster richColors closeButton position="bottom-right" />
      </MotionConfig>
    </AuthProvider>
  </StrictMode>,
);
