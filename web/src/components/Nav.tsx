import { useState } from "react";
import { NavLink, Link } from "react-router-dom";
import { useAccount, useConnect, useDisconnect, useBalance, useSwitchChain } from "wagmi";
import { chain, POKER_ADDRESS } from "../config";
import { Modal, shortAddr, eth, Avatar } from "./ui";

export function Nav() {
  return (
    <header className="nav">
      <div className="container nav-inner">
        <Link to="/" className="brand">
          <div className="brand-mark"><span>?</span></div>
          Indian Hold'em
        </Link>
        <nav className="nav-links">
          <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>Tables</NavLink>
          <NavLink to="/how" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>How it works</NavLink>
        </nav>
        <div className="nav-right">
          <span className="net-pill"><span className={`dot ${POKER_ADDRESS ? "" : "off"}`} />{chain.name}</span>
          <ConnectButton />
        </div>
      </div>
    </header>
  );
}

export function ConnectButton({ big }: { big?: boolean }) {
  const { address, isConnected, chainId } = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const { data: bal } = useBalance({ address, chainId: chain.id, query: { refetchInterval: 8000 } });
  const [open, setOpen] = useState(false);

  if (isConnected && chainId !== chain.id) {
    return (
      <button className="btn btn-hot btn-sm" onClick={() => switchChain({ chainId: chain.id })}>
        Switch to {chain.name}
      </button>
    );
  }
  if (isConnected && address) {
    return (
      <button className="btn btn-sm" onClick={() => disconnect()} title="Disconnect">
        <Avatar addr={address} size={20} />
        <span className="mono">{bal ? `${eth(bal.value, 3)} ETH` : ""}</span>
        <span className="muted mono">{shortAddr(address)}</span>
      </button>
    );
  }
  return (
    <>
      <button className={`btn btn-primary ${big ? "btn-lg" : "btn-sm"}`} onClick={() => setOpen(true)}>
        Connect wallet
      </button>
      <Modal open={open} onClose={() => setOpen(false)}>
        <div className="eyebrow">Connect</div>
        <h3 className="h3" style={{ margin: "8px 0 6px" }}>Choose a wallet</h3>
        <p className="muted" style={{ fontSize: 14, marginTop: 0 }}>
          You'll be prompted to add {chain.name} if it isn't in your wallet yet.
        </p>
        <div style={{ display: "grid", gap: 10, marginTop: 18 }}>
          {connectors.map((c) => (
            <button
              key={c.uid}
              className="btn btn-lg"
              style={{ justifyContent: "flex-start" }}
              disabled={isPending}
              onClick={() => connect({ connector: c, chainId: chain.id }, { onSuccess: () => setOpen(false) })}
            >
              {c.icon ? <img src={c.icon} width={22} height={22} alt="" /> : <span className="brand-mark" style={{ width: 22, height: 22 }}><span>◆</span></span>}
              {c.name === "Injected" ? "Browser wallet" : c.name}
            </button>
          ))}
        </div>
      </Modal>
    </>
  );
}
