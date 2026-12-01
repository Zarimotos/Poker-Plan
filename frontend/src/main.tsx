import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { createQueryClient } from "./app/query-client";
import { routes } from "./app/router";
import { AuthProvider } from "./hooks/auth/AuthProvider";
import "./styles/ui.css";
import "./styles/landing.css";
import "./styles/session.css";

const root = document.getElementById("root");
if (!root) throw new Error("Root element is missing.");
const router = createBrowserRouter(routes);

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
