import { CRM } from "@/components/atomic-crm/root/CRM";
import {
  authProvider,
  dataProvider,
} from "@/components/atomic-crm/providers/fakerest";
import { memoryStore } from "ra-core";

const DemoBanner = () => (
  <div
    style={{
      position: "fixed",
      right: 8,
      bottom: window.innerWidth < 768 ? 76 : 8,
      zIndex: 60,
      maxWidth: "calc(100vw - 16px)",
      padding: "3px 10px",
      borderRadius: 999,
      background: "rgba(24,24,27,0.86)",
      color: "#fff",
      font: "500 11px/1.5 system-ui, sans-serif",
      pointerEvents: "none",
    }}
  >
    Demo with invented data. Nothing is saved.
  </div>
);

const App = () => (
  <>
    <CRM
      dataProvider={dataProvider}
      authProvider={authProvider}
      store={memoryStore()}
      disableTelemetry
    />
    <DemoBanner />
  </>
);

export default App;
