// Lets this one-machine Jenkins run the pipeline itself, under the label it asks for.
import jenkins.model.Jenkins

def jenkins = Jenkins.get()
jenkins.setLabelString('relayops')
jenkins.setNumExecutors(2)
jenkins.save()
