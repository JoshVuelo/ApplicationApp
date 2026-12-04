import type { Job } from "../lib/data";
import { jobSources, platformOf } from "../lib/format";

/** Tags for every platform a job was found on. */
export function PlatformTags({ job }: { job: Job }) {
  const tags = [...new Set(jobSources(job).map(platformOf))];
  return (
    <span className="platforms">
      {tags.map((t) => (
        <span key={t} className="platform" data-platform={t}>
          {t}
        </span>
      ))}
    </span>
  );
}
