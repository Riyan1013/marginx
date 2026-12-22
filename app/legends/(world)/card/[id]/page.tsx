import type { Metadata } from "next"
import { CardDetails } from "@/components/legends/world/card-details"

export const metadata: Metadata = { title: "Card" }

export default async function CardPage(props: PageProps<"/legends/card/[id]">) {
  const { id } = await props.params
  return <CardDetails id={id} />
}
