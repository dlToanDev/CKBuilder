import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { AppLayout } from "./layouts/AppLayout";
import { Documentation } from "./pages/Documentation";
import { Marketplace } from "./pages/Marketplace";
import { Network } from "./pages/Network";
import { NotFound } from "./pages/NotFound";
import { Overview } from "./pages/Overview";
import { Playground } from "./pages/Playground";
import { SettingsPage } from "./pages/Settings";
import { Transactions } from "./pages/Transactions";
import "./styles/app.css";

const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { path: "/", element: <Overview /> },
      { path: "/marketplace", element: <Marketplace /> },
      { path: "/playground", element: <Playground /> },
      { path: "/transactions", element: <Transactions /> },
      { path: "/network", element: <Network /> },
      { path: "/docs", element: <Documentation /> },
      { path: "/settings", element: <SettingsPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
