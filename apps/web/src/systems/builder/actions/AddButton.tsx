import { Plus } from "lucide-react";
import { Button } from "../../../design/Button.tsx";
import { Group } from "../../../design/Frame.tsx";

/** Adds one more to the list above it. */
export const AddButton = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <Group>
    <Button icon={Plus} onClick={onClick}>
      {children}
    </Button>
  </Group>
);
