import { createRoot } from "react-dom/client";
import AuthGate from "./app/AuthGate";
import "./styles.css";
import favicon from "./assets/favicon.png";

// ícono de la pestaña (se arma desde el código para que también ande en la versión de un solo archivo)
const link = document.createElement("link");
link.rel = "icon";
link.type = "image/png";
link.href = favicon;
document.head.appendChild(link);

createRoot(document.getElementById("root")!).render(<AuthGate />);
