import { PageHeader } from "./ui";

/** Temporary placeholder while a workstream builds the real screen. */
export const ComingSoon = ({ title, note }: { title: string; note?: string }) => (
  <div>
    <PageHeader title={title} subtitle={note ?? "Being built."} />
  </div>
);
