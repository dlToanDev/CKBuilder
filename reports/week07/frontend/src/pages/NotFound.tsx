import { Link } from "react-router-dom";
import { Card, EmptyState } from "../components/ui";

export function NotFound() {
  return (
    <Card>
      <EmptyState title="This page does not exist">
        <Link to="/" className="text-accent hover:underline">Go to the overview</Link>
      </EmptyState>
    </Card>
  );
}
