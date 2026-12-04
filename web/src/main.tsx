import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import { WagmiProvider } from "wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { wagmiConfig } from "./config";
import { Nav } from "./components/Nav";
import { ToastProvider } from "./components/ui";
import { Lobby } from "./pages/Lobby";
import { TablePage } from "./pages/Table";
import { HowItWorks } from "./pages/HowItWorks";
import "./styles.css";

const queryClient = new QueryClient();

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <BrowserRouter>
            <ScrollTop />
            <div className="backdrop" />
            <Nav />
            <Routes>
              <Route path="/" element={<Lobby />} />
              <Route path="/table/:id" element={<TablePage />} />
              <Route path="/how" element={<HowItWorks />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>,
);
