import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/layout";
import { ConversationPage } from "./pages/conversation";
import { EvaluationDetailPage } from "./pages/evaluation-detail";
import { EvaluationsPage } from "./pages/evaluations";
import { JobTypePage } from "./pages/job-type";
import { LoginPage } from "./pages/login";
import { ProfilePage } from "./pages/profile";
import { RecordDetailPage } from "./pages/record-detail";
import { RecordsPage } from "./pages/records";
import { StackPage } from "./pages/stack";
import { StacksPage } from "./pages/stacks";
import { WorkbenchPage } from "./pages/workbench";

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Layout />}>
        <Route path="/" element={<WorkbenchPage />} />
        <Route path="/job-types/:jobTypeId" element={<JobTypePage />} />
        <Route path="/stacks" element={<StacksPage />} />
        <Route path="/stacks/:stackId" element={<StackPage />} />
        <Route path="/conversations/:conversationId" element={<ConversationPage />} />
        <Route path="/records" element={<RecordsPage />} />
        <Route path="/records/:conversationId" element={<RecordDetailPage />} />
        <Route path="/evaluations" element={<EvaluationsPage />} />
        <Route path="/evaluations/:evaluationId" element={<EvaluationDetailPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
