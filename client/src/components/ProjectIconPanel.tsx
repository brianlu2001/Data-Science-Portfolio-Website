import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { RefreshCw, Wand2 } from 'lucide-react';
import type { Project } from '@shared/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, updateProjectCache } from '@/lib/queryClient';
import { formFor } from '@/metal/forms';
import MetalObject from '@/metal/MetalObject';

export const castIcon = async (body: { projectId: number; another?: boolean; hint?: string }) =>
  (await (await apiRequest('POST', '/api/project-icon', body)).json()) as { icon: NonNullable<Project['icon']> };

/** Shows a project's metal icon while editing, and lets the owner ask for a different one. */
export default function ProjectIconPanel({ project }: { project: Project }) {
  const { toast } = useToast();
  const [hint, setHint] = useState('');
  useEffect(() => setHint(''), [project.id]);
  const { data: status } = useQuery<{ ai: boolean }>({ queryKey: ['/api/project-icon'] });
  const cast = useMutation({
    mutationFn: castIcon,
    onSuccess: () => { updateProjectCache(project); setHint(''); },
    onError: () => toast({ title: 'No new icon', description: 'The icon could not be changed. The current one is still in place.', variant: 'destructive' }),
  });
  const wish = hint.trim();
  return (
    <div className="icon-panel">
      <div className="icon-panel-metal" data-busy={cast.isPending || undefined}><MetalObject form={formFor(project)} /></div>
      <div className="space-y-3">
        <div>
          <p className="text-white font-medium">Project icon</p>
          <p className="text-gray-400 text-sm">
            {project.icon?.kind === 'logo' ? 'A brand logo, cast in metal. Logos may appear on more than one project.' : project.icon?.model ? 'A 3D object designed for this project. No other project uses it.' : 'A shape no other project uses.'}
            {' '}It stays with this title, even if you delete the project and add it again.
          </p>
        </div>
        <div>
          <Label htmlFor="icon-hint" className="text-gray-300">What should it be? (optional)</Label>
          <Input id="icon-hint" value={hint} maxLength={200} onChange={event => setHint(event.target.value)} disabled={cast.isPending}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (wish) cast.mutate({ projectId: project.id, hint: wish }); } }}
            className="bg-charcoal-800 border-gray-600 text-white mt-1" placeholder="a rocket" />
        </div>
        <Button type="button" variant="outline" disabled={cast.isPending} className="glass-effect border-gray-600 text-gray-300 hover:text-white"
          onClick={() => cast.mutate({ projectId: project.id, another: true, hint: wish })}>
          {wish ? <Wand2 size={14} className="mr-2" /> : <RefreshCw size={14} className="mr-2" />}
          {cast.isPending ? 'Designing...' : wish ? 'Cast this icon' : 'Try another icon'}
        </Button>
        {(cast.isPending || project.iconPending) && <p className="text-gray-400 text-xs" role="status">The AI designs the object, checks its own render and refines it. This takes one to three minutes. You can keep working, but leave this page open.</p>}
        {status && !status.ai && <p className="text-amber-300 text-xs">No AI key is set, so icons are matched by keywords and known brand names only. Add OPENAI_API_KEY in Vercel to have 3D objects designed for new projects.</p>}
      </div>
    </div>
  );
}
