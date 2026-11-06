import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'
import { useState } from 'react'
import { Eye, EyeOff2, Plus, Trash } from 'reicon-react'

type EnvRow = { key: string; value: string }

function parseEnv(raw: string): EnvRow[] {
    if (!raw.trim()) return [{ key: '', value: '' }]
    const rows = raw
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => {
            const idx = line.indexOf('=')
            if (idx === -1) return { key: line, value: '' }
            return { key: line.slice(0, idx).trim(), value: line.slice(idx + 1).trim() }
        })
    return rows.length > 0 ? rows : [{ key: '', value: '' }]
}

function serializeEnv(rows: EnvRow[]): string {
    return rows
        .filter((r) => r.key.trim())
        .map((r) => `${r.key.trim()}=${r.value}`)
        .join('\n')
}

export function EnvPanel({
    env,
    inheritedEnv,
    onSave,
    isSaving,
}: {
    env: string
    inheritedEnv?: string
    onSave: (nextEnv: string) => void
    isSaving?: boolean
}) {
    const [mode, setMode] = useState<'table' | 'raw'>('table')
    const [rows, setRows] = useState<EnvRow[]>(() => parseEnv(env))
    const [rawText, setRawText] = useState(env)
    const [revealSecrets, setRevealSecrets] = useState(false)

    function switchMode(next: 'table' | 'raw') {
        if (next === mode) return
        if (next === 'raw') {
            setRawText(serializeEnv(rows))
        } else {
            setRows(parseEnv(rawText))
        }
        setMode(next)
    }

    function handleSave() {
        const finalEnv = mode === 'raw' ? rawText.trim() : serializeEnv(rows)
        onSave(finalEnv)
    }

    function updateRow(idx: number, field: 'key' | 'value', val: string) {
        setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r)))
    }

    function addRow() {
        setRows((prev) => [...prev, { key: '', value: '' }])
    }

    function removeRow(idx: number) {
        setRows((prev) => (prev.length <= 1 ? [{ key: '', value: '' }] : prev.filter((_, i) => i !== idx)))
    }

    return (
        <div className="flex flex-col gap-4">
            <Card>
                <CardHeader>
                    <div>
                        <CardTitle className="text-base font-semibold">Environment Variables</CardTitle>
                        <CardDescription>
                            Injected at build time and container runtime. Redeploy the service for changes to take effect.
                        </CardDescription>
                    </div>
                    <CardAction>
                        <div className="flex items-center gap-2">
                            {mode === 'table' ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => setRevealSecrets((r) => !r)}
                                >
                                    {revealSecrets ? <EyeOff2 data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
                                    {revealSecrets ? 'Mask values' : 'Reveal values'}
                                </Button>
                            ) : null}
                            <div className="bg-muted flex rounded-full p-0.5">
                                {(['table', 'raw'] as const).map((m) => (
                                    <button
                                        key={m}
                                        type="button"
                                        onClick={() => switchMode(m)}
                                        className={cn(
                                            'rounded-full px-3 py-1 text-xs font-semibold capitalize transition-colors',
                                            mode === m ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        {m === 'table' ? 'Key / Value' : 'Raw .env'}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </CardAction>
                </CardHeader>

                <CardContent className="gap-3">
                    {mode === 'table' ? (
                        <div className="flex flex-col gap-2">
                            {rows.map((row, index) => (
                                <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
                                    <Input
                                        value={row.key}
                                        onChange={(e) => updateRow(index, 'key', e.target.value)}
                                        placeholder="VARIABLE_NAME"
                                        className="font-mono text-xs"
                                    />
                                    <Input
                                        type={revealSecrets ? 'text' : 'password'}
                                        value={row.value}
                                        onChange={(e) => updateRow(index, 'value', e.target.value)}
                                        placeholder="value"
                                        className="font-mono text-xs"
                                    />
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label="Remove variable"
                                        onClick={() => removeRow(index)}
                                    >
                                        <Trash />
                                    </Button>
                                </div>
                            ))}
                            <div>
                                <Button type="button" variant="outline" size="xs" onClick={addRow}>
                                    <Plus data-icon="inline-start" />
                                    Add Variable
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <Textarea
                            value={rawText}
                            onChange={(e) => setRawText(e.target.value)}
                            rows={10}
                            placeholder={'DATABASE_URL=postgresql://...\nPORT=3000'}
                            className="font-mono text-xs"
                        />
                    )}
                </CardContent>

                <CardFooter className="border-border justify-between border-t">
                    <span className="text-muted-foreground text-xs">
                        {rows.filter((r) => r.key.trim()).length} service variables configured
                    </span>
                    <Button onClick={handleSave} disabled={isSaving}>
                        {isSaving ? 'Saving...' : 'Save Environment'}
                    </Button>
                </CardFooter>
            </Card>

            {inheritedEnv ? (
                <Card>
                    <CardHeader>
                        <div className="flex items-center gap-2">
                            <CardTitle className="text-sm font-semibold">Inherited Project Variables</CardTitle>
                            <Badge variant="outline">Shared</Badge>
                        </div>
                        <CardDescription>Defined at the project level and automatically available to this service.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <pre
                            onClick={() => {
                                void navigator.clipboard.writeText(inheritedEnv)
                                toast.add({ type: 'info', title: 'Copied inherited env' })
                            }}
                            className="bg-muted cursor-pointer overflow-x-auto rounded-xl p-3 font-mono text-xs"
                        >
                            {inheritedEnv}
                        </pre>
                    </CardContent>
                </Card>
            ) : null}
        </div>
    )
}
