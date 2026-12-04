import { motion } from "framer-motion";
import { RANKS, SUIT_GLYPHS, rankOf, suitOf } from "@sdk";

interface Props {
  card?: number | null; // card index, or -1/null for face-down
  width?: number;
  mine?: boolean; // your own hidden card
  empty?: boolean;
  winning?: boolean;
  delay?: number;
  encrypted?: boolean;
}

export function PlayingCard({ card, width = 64, mine, empty, winning, delay = 0, encrypted }: Props) {
  const style = { ["--w" as any]: `${width}px` };
  if (empty) return <div className="pcard empty" style={style} />;
  const known = card !== undefined && card !== null && card >= 0;
  const rank = known ? RANKS[rankOf(card!)] : "";
  const suit = known ? SUIT_GLYPHS[suitOf(card!)] : "";
  const red = known && (suitOf(card!) === 1 || suitOf(card!) === 2);
  return (
    <motion.div
      className={`pcard ${known ? "flipped" : ""} ${mine ? "mine" : ""} ${winning ? "winning" : ""}`}
      style={style}
      initial={{ opacity: 0, y: -24, rotate: -6, scale: 0.9 }}
      animate={{ opacity: 1, y: 0, rotate: 0, scale: 1 }}
      transition={{ delay, type: "spring", stiffness: 260, damping: 22 }}
    >
      <div className="pcard-inner">
        <div className="pcard-back">
          <span className="glyph">{mine ? "?" : "◆"}</span>
          {encrypted && <div className="shimmer" />}
        </div>
        <div className={`pcard-face ${red ? "red" : ""}`}>
          <div>
            <div className="pcard-rank">{rank === "T" ? "10" : rank}</div>
            <div className="pcard-suit-sm">{suit}</div>
          </div>
          <div className="pcard-suit-lg">{suit}</div>
        </div>
      </div>
    </motion.div>
  );
}
