import type { ViewValidationV1 } from "@sweetroll/rules/documents";
import { CircleAlert, TriangleAlert } from "lucide-react";
import styles from "./sheet.module.css";

/** What the rules of a system say about a value, under that value. */
export function Validations({ of }: { of: readonly ViewValidationV1[] }) {
  return of.map(({ validationId, severity, message }) => {
    const Icon = severity === "error" ? CircleAlert : TriangleAlert;
    return (
      <p key={validationId} className={styles[severity]}>
        <Icon size={16} aria-hidden />
        <span>{message}</span>
      </p>
    );
  });
}
