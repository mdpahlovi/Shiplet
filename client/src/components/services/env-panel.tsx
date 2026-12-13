import { useAppForm } from '@/components/form/form-context'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { useState } from 'react'
import { Plus, Trash } from 'reicon-react'
import { z } from 'zod'

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' }
const UNESCAPES = Object.fromEntries(Object.entries(ESCAPES).map(([escaped, raw]) => [raw, `\\${escaped}`]))

function parseValue(input: string) {
    const text = input.trim()

    const doubleQuoted = text.match(/^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/s)
    if (doubleQuoted) return doubleQuoted[1].replace(/\\([nrt"\\])/g, (_, char: string) => ESCAPES[char] ?? char)

    const singleQuoted = text.match(/^'([^']*)'\s*(?:#.*)?$/s)
    if (singleQuoted) return singleQuoted[1]

    // Unquoted: a " #" starts an inline comment.
    return text.replace(/\s+#.*$/, '')
}

const isClosedQuote = (raw: string) => (raw.startsWith('"') ? /^"(?:[^"\\]|\\.)*"/s : /^'[^']*'/).test(raw)

function parseEnv(text: string) {
    const rows = []
    const lines = text.split(/\r?\n/)

    for (let i = 0; i < lines.length; i++) {
        const entry = lines[i].trim().replace(/^export\s+/, '')
        if (entry === '' || entry.startsWith('#')) continue

        const separator = entry.indexOf('=')
        if (separator === -1) {
            rows.push({ key: entry, value: '' })
            continue
        }

        let raw = entry.slice(separator + 1).trim()

        // Quoted values may span lines; only join them if a closing quote exists.
        if ((raw.startsWith('"') || raw.startsWith("'")) && !isClosedQuote(raw)) {
            for (let j = i + 1, joined = raw; j < lines.length; j++) {
                joined += `\n${lines[j]}`
                if (isClosedQuote(joined)) {
                    raw = joined
                    i = j
                    break
                }
            }
        }

        rows.push({ key: entry.slice(0, separator).trim(), value: parseValue(raw) })
    }

    return rows
}

const needsQuotes = (value: string) => /[\s"'#]/.test(value)
const quote = (value: string) => `"${value.replace(/[\\"\n\r\t]/g, (char) => UNESCAPES[char] ?? char)}"`

function serializeEnv(values: { key: string; value: string }[]) {
    return values
        .filter(({ key, value }) => key.trim() !== '' || value !== '')
        .map(({ key, value }) => `${key.trim()}=${needsQuotes(value) ? quote(value) : value}`)
        .join('\n')
}

const environmentSchema = z.object({
    values: z
        .array(
            z.object({
                key: z.string().trim().min(1, 'Key is required').regex(KEY_PATTERN, 'Invalid key, e.g. MY_VAR_1'),
                value: z.string(),
            }),
        )
        .min(1, 'At least one environment variable is required'),
})

export function EnvPanel({ serviceId, canManage }: { serviceId: string; canManage: boolean }) {
    const [mode, setMode] = useState<'table' | 'raw'>('table')
    // Kept separately so re-serializing doesn't clobber in-progress typing.
    const [rawText, setRawText] = useState('')

    const form = useAppForm({
        defaultValues: {
            values: [{ key: '', value: '' }],
        },
        validators: { onSubmit: environmentSchema },
        onSubmit: async ({ value }) => {
            console.log(value)
        },
    })

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void form.handleSubmit()
            }}
        >
            <Card>
                <CardHeader>
                    <CardTitle>Environment Variables</CardTitle>
                    <CardDescription>
                        Injected at build time and container runtime. Redeploy the service for changes to take effect.
                    </CardDescription>
                    <CardAction>
                        <div className="bg-muted flex rounded-full p-0.5">
                            {(['table', 'raw'] as const).map((m) => (
                                <button
                                    key={m}
                                    type="button"
                                    onClick={() => {
                                        if (m === 'raw' && mode !== 'raw') setRawText(serializeEnv(form.state.values.values))
                                        setMode(m)
                                    }}
                                    className={cn(
                                        'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                                        mode === m ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    {m === 'table' ? 'Key / Value' : 'Raw .env'}
                                </button>
                            ))}
                        </div>
                    </CardAction>
                </CardHeader>

                <CardContent>
                    <form.AppField name="values">
                        {(field) => {
                            return mode === 'table' ? (
                                <>
                                    {field.state.value.map((_, index) => (
                                        <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1.5fr_auto]">
                                            <form.AppField name={`values[${index}].key`}>
                                                {(field) => <field.FormInput placeholder="VARIABLE_KEY" />}
                                            </form.AppField>
                                            <form.AppField name={`values[${index}].value`}>
                                                {(field) => <field.FormInput placeholder="VARIABLE_VALUE" />}
                                            </form.AppField>
                                            <Button
                                                type="button"
                                                variant="destructive"
                                                size="icon"
                                                onClick={() => field.removeValue(index)}
                                            >
                                                <Trash />
                                            </Button>
                                        </div>
                                    ))}
                                    <div>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="xs"
                                            onClick={() => field.pushValue({ key: '', value: '' })}
                                        >
                                            <Plus data-icon="inline-start" />
                                            Add Variable
                                        </Button>
                                    </div>
                                </>
                            ) : (
                                <field.FormTextarea
                                    value={rawText}
                                    onChange={(e) => {
                                        setRawText(e.target.value)
                                        field.handleChange(parseEnv(e.target.value))
                                    }}
                                    placeholder={'NODE_ENV=production\nPORT=3000'}
                                />
                            )
                        }}
                    </form.AppField>
                </CardContent>

                {canManage ? (
                    <CardFooter className="border-border justify-end border-t">
                        <form.AppForm>
                            <form.FormSubmit label="Save Environment" />
                        </form.AppForm>
                    </CardFooter>
                ) : null}
            </Card>
        </form>
    )
}
