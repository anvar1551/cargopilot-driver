import { useLocalSearchParams } from "expo-router";
import MyWorkWorkspace from "@/components/work/MyWorkWorkspace";
export default function WorkDetail() { const { id } = useLocalSearchParams<{ id: string }>(); return <MyWorkWorkspace orderId={typeof id === "string" ? id : undefined} />; }
