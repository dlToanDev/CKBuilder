import { createContext, useContext } from "react";
import type { ApiError, NetworkStatus } from "../services/api";

export interface NetworkState {
  data: NetworkStatus | null;
  error: ApiError | null;
}

/** One reading of the Fiber network, shared by the header, the sidebar and the pages. */
export const NetworkContext = createContext<NetworkState>({ data: null, error: null });
export const useNetwork = () => useContext(NetworkContext);
