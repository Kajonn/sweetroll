import styles from "./scenes.module.css";
import { pictureAddress } from "./scenes.ts";

/** A small copy of a picture. Its name stands next to it. */
export const Thumb = ({ campaignId, fileId }: { campaignId: string; fileId: string }) => (
  <img
    className={styles.thumb}
    src={pictureAddress(campaignId, fileId, "small")}
    alt=""
    loading="lazy"
    width={64}
    height={48}
  />
);
