import { Suspense } from "react";
import { JobView } from "@/components/JobView";

export default function Page() {
  return (
    <Suspense fallback={<div className="card shimmer aspect-[16/7]" />}>
      <JobView />
    </Suspense>
  );
}
