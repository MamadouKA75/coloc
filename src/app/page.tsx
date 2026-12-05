import { Dashboard } from "@/components/dashboard/Dashboard";
import { StoreProvider } from "@/lib/store";

export default function Page() {
  return (
    <StoreProvider>
      <Dashboard />
    </StoreProvider>
  );
}
