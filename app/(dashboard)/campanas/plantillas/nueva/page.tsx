import type { Metadata } from 'next';
import { TemplateEditor } from '@/components/campaigns/template-editor';

export const metadata: Metadata = { title: 'Nueva plantilla · NIIX' };

export default function NewCampaignTemplatePage() {
  return <TemplateEditor />;
}
