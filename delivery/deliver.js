const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { MongoClient } = require("mongodb");
const Route = require('./route.js');

require('dotenv').config();

function getParameter(ref, components) {
    const parameter = ref.replace(/^#\//, '').split('/').pop();

    if (parameter in components.parameters) {
        return components.parameters[parameter];
    }
}

async function fetchAPIRoutes() {
    const apiDocsServicesPaths = [
        "heralds-of-chaos.openapi.yaml",
        "gy-accounts.openapi.yaml",
        "gy-books.openapi.yaml"
    ].map(file => path.join(__dirname, '..', 'reference', file));

    const routes = new Array();

    for (const servicePath of apiDocsServicesPaths) {
        const yamlText = fs.readFileSync(servicePath, 'utf8');
        const openApiSpec = yaml.load(yamlText);

        const serverUrl = openApiSpec?.servers?.[0]?.url;
        let servicePrefix = "";

        if (typeof serverUrl === 'string' && serverUrl.length > 0) {
            const firstPathSegment = new URL(serverUrl, 'http://localhost')
                .pathname
                .split('/')
                .filter(Boolean)[0];

            if (firstPathSegment) {
                servicePrefix = "/" + firstPathSegment;
            }
        }

        const paths = openApiSpec.paths;

        for (const path in paths) {
            for (const method in paths[path]) {
                const route = paths[path][method];
                const parameters = route.parameters || [];
                const roles = route['x-roles'] || [];

                const resolvedParameters = parameters.map(param => {
                    if (param.$ref) {
                        return getParameter(param.$ref, openApiSpec.components);
                    }
                    return param;
                });

                const queryParameters = resolvedParameters.filter(p => p.in === 'query');
                const pathVariables = resolvedParameters.filter(p => p.in === 'path');
                const headers = resolvedParameters.filter(p => p.in === 'header');
                const body = route.requestBody ? route.requestBody.content : null;

                const routeObject = new Route(
                    servicePrefix,
                    path,
                    method.toUpperCase(),
                    queryParameters,
                    pathVariables,
                    headers,
                    body,
                    roles
                );

                routes.push(routeObject);
            }
        }
    }

    return routes;
}

async function insert() {
    const dbUrl = process.env.MONGO_URI
    const dbName = "APIGateway"
    const collectionName = "APIDocs"
    const client = new MongoClient(dbUrl);

    const routes = await fetchAPIRoutes();

    try {
        await client.connect();
        const db = client.db(dbName);
        const collection = db.collection(collectionName);

        await collection.deleteMany({});
        console.log("Database flushed.");

        const result = await collection.insertMany(routes);
        console.log(`${result.insertedCount} documents saved.`);

        return result;
    } catch (error) {
        console.error("Error inserting document:", error);
    } finally {
        await client.close();
    }
}

insert();