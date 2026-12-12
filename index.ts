// #!/usr/bin/env babel-node
// -*- coding: utf-8 -*-
/** @module index */
'use strict'
// region import
import type {Mapping} from 'clientnode'
import type {
    Http2Server as HttpServer,
    Http2ServerResponse as HTTPServerResponse,
    Http2ServerRequest as HTTPServerRequest
} from 'http2'

import {CLOSE_EVENT_NAMES, represent} from 'clientnode'
import {createServer as createHttp2Server} from 'http2'
import {createServer} from 'http'
import polyfillLibrary from 'polyfill-library'
import url from 'url'
// endregion
// region types
const Flags = ['always', 'gated'] as const
type Flag = typeof Flags[number]
const UnknownTechnologyConfigurations = ['ignore', 'polyfill'] as const
type UnknownTechnologyConfiguration =
    typeof UnknownTechnologyConfigurations[number]
// endregion
/**
 * Handles incoming requests by serving polyfill bundles for "/polyfill.*"
 * urls configured via "excludes", "features", "flags" and "unknown" query
 * parameters. Answers all other urls with status code 404 and failures with
 * 500.
 * @param request - Incoming request.
 * @param response - Response to write to.
 * @returns Promise resolving when the response has been ended.
 */
export const requestHandler = async (
    request: HTTPServerRequest, response: HTTPServerResponse
): Promise<void> => {
    try {
        console.info('Got request url', request.url)

        if (request.url.startsWith('/polyfill.')) {
            // region parse query parameter
            const parsedURL = url.parse(request.url, true)
            const queryParameter = parsedURL.query

            let excludes: Array<string> = []
            for (const parameter of ([] as Array<string>).concat(
                queryParameter.excludes || []
            ))
                excludes = excludes.concat(parameter.split(','))

            let features: Array<string> = []
            for (const parameter of ([] as Array<string>).concat(
                queryParameter.features || []
            ))
                features = features.concat(parameter.split(','))

            let flags: Array<Flag> = []
            for (const parameter of ([] as Array<string>).concat(
                queryParameter.flags || []
            ))
                flags = flags.concat(
                    parameter
                        .split(',')
                        .filter((flagCandidate: string): boolean =>
                            Flags.includes(flagCandidate as Flag)
                        ) as Array<Flag>
                )

            const givenUnknown: Array<string> =
                ([] as Array<string>).concat(queryParameter.unknown || [])
            const unknown: UnknownTechnologyConfiguration =
                givenUnknown.length &&
                UnknownTechnologyConfigurations.includes(
                    givenUnknown[0] as UnknownTechnologyConfiguration
                ) ?
                    givenUnknown[0] as UnknownTechnologyConfiguration :
                    'polyfill'
            // endregion
            // region build feature options
            const featureOptions: Mapping<{flags: Array<Flag>}> = {}
            for (const feature of features) {
                const [option, ...featureFlags] = feature.split('|')

                featureOptions[option] = {
                    flags: featureFlags.length ?
                        featureFlags.filter((
                            flagCandidate: string
                        ): flagCandidate is Flag =>
                            Flags.includes(flagCandidate as Flag)
                        ) :
                        flags
                }
            }
            // endregion
            // region build configuration and log
            const configuration = {
                excludes,
                features: featureOptions,
                // NOTE: Respects requests without query parameter as well.
                minify: (parsedURL.pathname ?? '').endsWith('.min.js'),
                uaString: request.headers['user-agent'],
                unknown
            }

            console.info(
                'Apply polyfill configuration: "' +
                `${represent(configuration)}"`
            )
            // endregion
            // region write response
            response.statusCode = 200
            response.setHeader(
                'Content-Type', 'text/javascript; charset=utf-8'
            )
            response.write(
                await polyfillLibrary.getPolyfillString(configuration) as
                    string
            )
            // endregion
        } else
            response.statusCode = 404
    } catch (error) {
        console.warn('Error occurred:', error)
        response.statusCode = 500
    } finally {
        response.end()
    }
}

const instance: HttpServer = (
    createServer as unknown as typeof createHttp2Server
)((...parameters) => {
    void requestHandler(...parameters)
})

const port =
    parseInt(process.argv[2] ?? (process.env.PORT ? process.env.PORT : 8080))

instance.listen(
    port, () => {
        console.info(`Listen on port ${String(port)} for incoming requests.`)
    }
)

for (const name of CLOSE_EVENT_NAMES)
    process.on(name, (error?: unknown) => {
        if (name === 'uncaughtException') {
            // NOTE: Crashes have to be visible and reported via exit code.
            console.error('Uncaught exception: stopping server.', error)

            process.exitCode = 1
        } else
            console.info(`\nGot "${name}" signal: stopping server.`)

        instance.close(() => {
            console.info('Server stopped.')
        })
    })
