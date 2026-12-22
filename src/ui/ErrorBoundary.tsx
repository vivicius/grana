// Se uma tela quebrar, mostra o que houve e um botão, em vez de deixar tudo preto.
import { Component, type ReactNode } from "react";

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const missing = /dynamically imported|module script|Importing a module/i.test(error.message);
    return (
      <div className="card stack-sm" role="alert" style={{ margin: "14px auto", maxWidth: 520 }}>
        <h2>Esta tela não abriu</h2>
        <p style={{ margin: 0 }}>{missing ? (navigator.onLine ? "Faltou baixar uma parte do app. Recarregar costuma resolver." : "Você está sem internet e esta tela ainda não tinha sido baixada.") : "Deu um erro aqui. Seus dados estão guardados."}</p>
        <button className="btn primary" onClick={() => location.reload()}>Recarregar</button>
        {!missing && <p className="muted tiny" style={{ margin: 0 }}>Se repetir, mande este texto: {error.message.slice(0, 200)}</p>}
      </div>
    );
  }
}
