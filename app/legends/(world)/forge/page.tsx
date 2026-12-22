import type { Metadata } from "next"
import { ForgeStudio } from "@/components/legends/world/forge"

export const metadata: Metadata = { title: "Forge" }

/** `?from=<saved analysis id>` preselects that analysis. */
export default async function ForgePage(props: PageProps<"/legends/forge">) {
  const { from } = await props.searchParams
  return <ForgeStudio fromAnalysis={typeof from === "string" ? from : undefined} />
}
