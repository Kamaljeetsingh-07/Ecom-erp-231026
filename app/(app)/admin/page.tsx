'use client';
import { UserManagement } from '@/components/user-management';
import { EmailDigestSettings } from '@/components/email-digest-settings';
import { NotifyMail } from '@/components/notify-mail';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';

export default function AdminPage() {
  return <Tabs defaultValue="people"><TabsList><TabsTrigger value="people">People & access</TabsTrigger><TabsTrigger value="email">Activity emails</TabsTrigger><TabsTrigger value="notify">Notify mail</TabsTrigger></TabsList>
    <TabsContent value="people"><UserManagement /></TabsContent><TabsContent value="email"><EmailDigestSettings /></TabsContent><TabsContent value="notify"><NotifyMail /></TabsContent></Tabs>;
}
