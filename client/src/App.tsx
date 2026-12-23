import { lazy, Suspense } from "react";
import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Helmet, HelmetProvider } from "react-helmet-async";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Portfolio from "@/pages/Portfolio";

import NotFound from "@/pages/not-found";

const AdminDashboard = lazy(() => import("@/pages/AdminDashboard"));
const ProjectView = lazy(() => import("@/pages/ProjectView"));

function Router() {
  return (
    <Suspense fallback={<main className="notice" role="status"><p>Loading...</p></main>}>
    <Switch>
      <Route path="/" component={Portfolio} />
      <Route path="/admin" component={AdminDashboard} />
      <Route path="/projects/:id" component={ProjectView} />
      <Route component={NotFound} />
    </Switch>
    </Suspense>
  );
}

function App() {
  return (
    <HelmetProvider>
      <Helmet defaultTitle="Brian Lu | AI/ML Portfolio" />
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </QueryClientProvider>
    </HelmetProvider>
  );
}

export default App;
